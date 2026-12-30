import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { config } from "./config.ts";
import { probeVideo } from "./ffmpeg.ts";
import { ensureDataDirs, HttpError, newProjectId, projectDir, saveProject } from "./store.ts";
import { PROJECT_SCHEMA, type Project, type TranscriptSource } from "../shared/types.ts";
import { aspectFromDims } from "../shared/meta.ts";

export interface CreateProjectOptions {
  kind: "upload" | "url" | "sample";
  originalName?: string;
  title?: string;
  referenceText?: string;
  rightsAcknowledged: boolean;
  transcriptSource?: "user" | "sample";
}

const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi"]);

function normalizedExt(name: string): string {
  const ext = path.extname(name).toLowerCase();
  return VIDEO_EXTS.has(ext) ? ext : ".mp4";
}

function clampText(value: string | undefined, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

/**
 * Create a project from a local file (upload, downloaded URL or sample).
 * The file is moved/copied into `data/projects/<id>/source/`.
 */
export async function createProjectFromFile(filePath: string, opts: CreateProjectOptions): Promise<Project> {
  if (!opts.rightsAcknowledged) {
    throw new HttpError(400, "请先确认你拥有或已获授权使用该参考视频");
  }
  await ensureDataDirs();
  const id = newProjectId();
  const dir = projectDir(id);
  const sourceDir = path.join(dir, "source");
  await fs.mkdir(sourceDir, { recursive: true });
  const ext = normalizedExt(opts.originalName ?? filePath);
  const dest = path.join(sourceDir, `video${ext}`);
  try {
    if (opts.kind === "upload" || opts.kind === "url") {
      try {
        await fs.rename(filePath, dest);
      } catch {
        await fs.copyFile(filePath, dest);
        await fs.rm(filePath, { force: true });
      }
    } else {
      await fs.copyFile(filePath, dest);
    }

    const meta = await probeVideo(dest);
    const now = new Date().toISOString();
    const originalName = clampText(opts.originalName, 160) || path.basename(filePath);
    const defaultTitle =
      opts.kind === "sample"
        ? "示例参考片：3 个动作，让播放量翻倍"
        : originalName.replace(/\.[a-z0-9]{2,5}$/i, "").trim() || "未命名复刻工程";
    const title = clampText(opts.title, 100) || defaultTitle;
    const referenceText = clampText(opts.referenceText, 20_000);
    const transcriptSource: TranscriptSource = referenceText
      ? opts.transcriptSource ?? "user"
      : opts.kind === "sample"
        ? "sample"
        : "none";

    const project: Project = {
      schema: PROJECT_SCHEMA,
      id,
      title,
      createdAt: now,
      updatedAt: now,
      source: {
        kind: opts.kind,
        name: originalName,
        originalName,
        videoPath: `source/video${ext}`,
        durationSec: meta.durationSec,
        width: meta.width,
        height: meta.height,
        fps: meta.fps,
        hasAudio: meta.hasAudio,
        sizeBytes: meta.sizeBytes,
        rightsAcknowledged: true,
        aspect: aspectFromDims(meta.width, meta.height),
        createdAt: now,
      },
      analysis: {
        status: "pending",
        progress: 0,
        stage: "等待拆解",
        styleTags: [],
        dominantColors: [],
        warnings: [],
        referenceText: referenceText || undefined,
        transcriptSource,
      },
      reference: { beats: [] },
      remix: {
        status: "none",
        progress: 0,
        stage: "",
        beats: [],
        warnings: [],
      },
      render: { status: "none", progress: 0, stage: "" },
      exportState: { status: "none", progress: 0, stage: "" },
    };
    await saveProject(project);
    return project;
  } catch (err) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

export async function createSampleProject(opts: {
  title?: string;
  referenceText?: string;
} = {}): Promise<Project> {
  const samplePath = path.join(config.samplesDir, "sample-viral.mp4");
  try {
    await fs.access(samplePath);
  } catch {
    throw new HttpError(400, "示例视频不存在，请先在项目根目录运行 `pnpm sample` 生成示例素材。");
  }
  let text = clampText(opts.referenceText, 20_000);
  let source: "user" | "sample" = "user";
  if (!text) {
    try {
      text = (await fs.readFile(path.join(config.samplesDir, "sample-transcript.txt"), "utf8")).trim();
      source = "sample";
    } catch {
      text = "";
    }
  }
  return createProjectFromFile(samplePath, {
    kind: "sample",
    originalName: "sample-viral.mp4",
    title: opts.title,
    referenceText: text,
    rightsAcknowledged: true,
    transcriptSource: source,
  });
}

/* ------------------------------------------------------------------ */
/* URL ingestion                                                       */
/* ------------------------------------------------------------------ */

function isPrivateAddress(ip: string): boolean {
  const addr = ip.toLowerCase();
  if (net.isIPv4(addr)) {
    const [a, b] = addr.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (net.isIPv6(addr)) {
    return (
      addr === "::1" ||
      addr === "::" ||
      addr.startsWith("fc") ||
      addr.startsWith("fd") ||
      addr.startsWith("fe80") ||
      addr.startsWith("::ffff:127.") ||
      addr.startsWith("::ffff:10.") ||
      addr.startsWith("::ffff:192.168.") ||
      addr.startsWith("::ffff:169.254.")
    );
  }
  return false;
}

async function assertSafeHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "视频链接格式不正确");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new HttpError(400, "只支持 http / https 视频直链");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new HttpError(400, "出于安全考虑，不能访问本机或内网地址");
  } else {
    let addrs: Array<{ address: string }>;
    try {
      addrs = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      throw new HttpError(400, "无法解析这个域名");
    }
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
      throw new HttpError(400, "出于安全考虑，不能访问本机、内网或无法验证的地址");
    }
  }
  return url;
}

/**
 * Download a direct video URL to a temp file. Platform page URLs (Douyin,
 * Bilibili, YouTube, ...) are intentionally not scraped: download the file
 * with a tool you trust, then upload it. Only direct media links work here.
 */
export async function downloadVideoToTemp(rawUrl: string): Promise<{ filePath: string; finalUrl: string; contentType: string }> {
  const maxBytes = config.maxUploadMb * 1024 * 1024;
  let current = await assertSafeHttpUrl(rawUrl.trim());
  let res: Response | undefined;
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(current, {
      method: "GET",
      redirect: "manual",
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; ViralForge/0.1; +local studio)",
        accept: "video/*,application/octet-stream,*/*",
      },
      signal: AbortSignal.timeout(150_000),
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location) throw new HttpError(400, "视频链接重定向缺少目标地址");
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      current = await assertSafeHttpUrl(new URL(location, current).toString());
      continue;
    }
    break;
  }
  if (!res) throw new HttpError(400, "视频下载失败");
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.text()).replace(/\s+/g, " ").slice(0, 160);
    } catch {
      /* ignore */
    }
    throw new HttpError(400, `视频下载失败（HTTP ${res.status}）。请确认这是公开可访问的视频直链。${detail ? ` ${detail}` : ""}`);
  }
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("text/html") || contentType.includes("application/json")) {
    await res.body?.cancel().catch(() => undefined);
    throw new HttpError(400, "这个链接返回的是网页而不是视频文件。这里只支持视频直链；抖音、B站、小红书等平台链接请先下载为文件再上传。");
  }
  const lengthHeader = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(lengthHeader) && lengthHeader > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new HttpError(400, `视频超过 ${config.maxUploadMb}MB 上限，请压缩或调整 REPLICA_MAX_UPLOAD_MB。`);
  }
  if (!res.body) throw new HttpError(400, "视频下载失败：响应为空");

  await ensureDataDirs();
  const filePath = path.join(config.dataDir, "tmp", `url-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.download`);
  const handle = await fs.open(filePath, "w");
  let total = 0;
  try {
    for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
      const buf = Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        throw new HttpError(400, `视频超过 ${config.maxUploadMb}MB 上限，请压缩或调整 REPLICA_MAX_UPLOAD_MB。`);
      }
      await handle.write(buf);
    }
  } catch (err: any) {
    await handle.close().catch(() => undefined);
    await fs.rm(filePath, { force: true }).catch(() => undefined);
    if (err instanceof HttpError) throw err;
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new HttpError(400, "下载超时，请检查链接是否可公开访问");
    }
    throw new HttpError(400, `视频下载失败：${err?.message ? String(err.message) : "网络错误"}`);
  }
  await handle.close();
  if (total < 1000) {
    await fs.rm(filePath, { force: true }).catch(() => undefined);
    throw new HttpError(400, "下载到的文件过小，可能不是有效的视频");
  }
  return { filePath, finalUrl: current.toString(), contentType };
}
