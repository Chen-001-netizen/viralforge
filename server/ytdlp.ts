import crypto from "node:crypto";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import { run } from "./ffmpeg.ts";
import { HttpError } from "./store.ts";
import { shortError } from "./utils.ts";

/**
 * Optional generic share-link downloader backed by yt-dlp.
 *
 * Douyin share links are handled by the built-in resolver (server/douyin.ts)
 * and do not need yt-dlp. Other platforms (Bilibili, YouTube, many others)
 * are delegated to the official yt-dlp executable. It is looked up in:
 *   1. REPLICA_YTDLP_PATH
 *   2. <dataDir>/bin/yt-dlp(.exe)   (downloaded from official GitHub releases)
 * If missing, it can be fetched lazily on first use (REPLICA_YTDLP_AUTO_DOWNLOAD).
 */

const MAX_BINARY_BYTES = 200 * 1024 * 1024;
let downloadPromise: Promise<{ path: string; version: string }> | null = null;
const versionCache = new Map<string, string>();

function assetName(): string {
  if (process.platform === "win32") return "yt-dlp.exe";
  if (process.platform === "darwin") return "yt-dlp_macos";
  if (process.platform === "linux") return process.arch === "arm64" || process.arch === "arm" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  throw new HttpError(400, "当前系统暂不支持自动安装 yt-dlp，请通过 REPLICA_YTDLP_PATH 指定可执行文件");
}

export function ytDlpBinaryPath(): string {
  return config.ytdlpPath || path.join(config.dataDir, "bin", assetName());
}

async function probeVersion(bin: string): Promise<string> {
  const cached = versionCache.get(bin);
  if (cached) return cached;
  const { stdout } = await run(bin, ["--version"], { timeoutMs: 20_000 });
  const version = stdout.trim().split(/\r?\n/).pop()?.trim() || "unknown";
  versionCache.set(bin, version);
  return version;
}

async function downloadYtDlp(target: string): Promise<void> {
  const url = config.ytdlpDownloadUrl || `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName()}`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  const part = `${target}.part`;
  await fs.rm(part, { force: true }).catch(() => undefined);
  let curlError: unknown;

  // Prefer curl when available: it is more tolerant of slow TLS handshakes
  // and mirrors/CDNs than Node's built-in fetch in some networks.
  const curlPath =
    process.platform === "win32"
      ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "curl.exe")
      : "curl";
  const hasCurl = process.platform === "win32" ? fsSync.existsSync(curlPath) : true;
  if (hasCurl) {
    try {
      await run(
        curlPath,
        ["-L", "--fail", "--silent", "--show-error", "--retry", "2", "--max-time", "600", "-A", "ViralForge/0.4.1 (+share-import)", "-o", part, url],
        { timeoutMs: 11 * 60 * 1000 },
      );
      const curlStat = await fs.stat(part).catch(() => undefined);
      if (curlStat && curlStat.size >= 1_000_000) {
        if (process.platform !== "win32") await fs.chmod(part, 0o755).catch(() => undefined);
        await fs.rename(part, target);
        return;
      }
      curlError = new Error("curl 下载的文件不完整");
    } catch (err) {
      curlError = err;
    }
    await fs.rm(part, { force: true }).catch(() => undefined);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "ViralForge/0.4.1 (+share-import)" },
      signal: AbortSignal.timeout(10 * 60 * 1000),
    });
  } catch (err: any) {
    const fetchMsg = err?.name === "TimeoutError" ? "下载超时" : shortError(err?.cause?.code ?? err?.cause?.message ?? err, 160);
    throw new Error([curlError ? `curl: ${shortError(curlError, 140)}` : "", `fetch: ${fetchMsg}`].filter(Boolean).join("；"));
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BINARY_BYTES) throw new Error("下载文件过大");
  if (!res.body) throw new Error("下载响应为空");
  const handle = await fs.open(part, "w");
  let total = 0;
  try {
    for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
      const buf = Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_BINARY_BYTES) throw new Error("下载文件过大");
      await handle.write(buf);
    }
  } catch (err) {
    await handle.close().catch(() => undefined);
    await fs.rm(part, { force: true }).catch(() => undefined);
    throw err;
  }
  await handle.close();
  if (total < 1_000_000) {
    await fs.rm(part, { force: true }).catch(() => undefined);
    throw new Error("下载到的 yt-dlp 文件不完整");
  }
  if (process.platform !== "win32") await fs.chmod(part, 0o755).catch(() => undefined);
  await fs.rename(part, target);
}

export async function ensureYtDlp(): Promise<{ path: string; version: string }> {
  if (config.ytdlpPath) {
    if (!fsSync.existsSync(config.ytdlpPath)) {
      throw new HttpError(400, `REPLICA_YTDLP_PATH 指向的文件不存在：${config.ytdlpPath}`);
    }
    try {
      return { path: config.ytdlpPath, version: await probeVersion(config.ytdlpPath) };
    } catch (err) {
      throw new HttpError(400, `REPLICA_YTDLP_PATH 指向的文件无法运行：${shortError(err, 160)}`);
    }
  }
  const target = ytDlpBinaryPath();
  if (fsSync.existsSync(target)) {
    try {
      return { path: target, version: await probeVersion(target) };
    } catch {
      // Corrupted/partial binary: allow the downloader to replace it.
      if (!config.ytdlpAutoDownload) {
        throw new HttpError(400, "本机缓存过 yt-dlp 但无法运行。请删除 data/bin 下对应文件，或设置 REPLICA_YTDLP_PATH。");
      }
      await fs.rm(target, { force: true }).catch(() => undefined);
    }
  }
  if (!config.ytdlpAutoDownload) {
    throw new HttpError(400, "未找到 yt-dlp。请设置 REPLICA_YTDLP_PATH，或开启 REPLICA_YTDLP_AUTO_DOWNLOAD 让工具自动下载。");
  }
  if (!downloadPromise) {
    downloadPromise = (async () => {
      try {
        await downloadYtDlp(target);
        const version = await probeVersion(target);
        return { path: target, version };
      } catch (err) {
        await fs.rm(target, { force: true }).catch(() => undefined);
        const hint = /HTTP 404/.test(String((err as any)?.message ?? ""))
          ? "当前系统/架构可能没有官方预编译文件"
          : shortError(err, 180);
        throw new HttpError(
          400,
          `当前平台需要 yt-dlp 才能解析该分享链接，但自动安装失败（${hint}）。请手动下载 yt-dlp 后设置 REPLICA_YTDLP_PATH，或先上传视频文件。`,
        );
      } finally {
        downloadPromise = null;
      }
    })();
  }
  return downloadPromise;
}

export interface GenericShareImportResult {
  filePath: string;
  title?: string;
  originalName: string;
  author?: string;
  description?: string;
  durationSec?: number;
  extractor: string;
  cleanupDir: string;
}

export async function importWithYtDlp(
  url: string,
  opts: { maxBytes: number; maxHeight: number },
): Promise<GenericShareImportResult> {
  const yt = await ensureYtDlp();
  const workDir = path.join(config.dataDir, "tmp", `ytdlp-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`);
  await fs.mkdir(workDir, { recursive: true });
  const outputTemplate = path.join(workDir, "share.%(ext)s");
  const maxHeight = Math.max(240, Math.round(opts.maxHeight));
  const format = [
    `bv*[height<=${maxHeight}][ext=mp4]+ba[ext=m4a]`,
    `b[height<=${maxHeight}][ext=mp4]`,
    `bv*[height<=${maxHeight}]+ba`,
    `b[height<=${maxHeight}]`,
    "b",
  ].join("/");
  const args = [
    "--no-playlist",
    "--no-warnings",
    "--no-progress",
    "--newline",
    "--restrict-filenames",
    "--no-mtime",
    "--write-info-json",
    "--socket-timeout",
    "25",
    "--retries",
    "2",
    "--fragment-retries",
    "2",
    "-f",
    format,
    "--merge-output-format",
    "mp4",
    "--max-filesize",
    String(Math.max(1, Math.floor(opts.maxBytes))),
    "-o",
    outputTemplate,
  ];
  if (config.ffmpegPath && config.ffmpegPath !== "ffmpeg") {
    args.push("--ffmpeg-location", path.dirname(config.ffmpegPath));
  }
  args.push(url);

  let failure: unknown;
  try {
    await run(yt.path, args, { timeoutMs: 15 * 60 * 1000 });
  } catch (err) {
    failure = err;
  }
  const entries = await fs.readdir(workDir).catch(() => [] as string[]);
  const media = entries
    .filter((name) => !/\.(json|part|ytdl|temp)$/i.test(name))
    .filter((name) => /\.(mp4|webm|mkv|mov|m4v|flv|ts|3gp)$/i.test(name));
  if (!media.length) {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    const detail = shortError(failure ?? "解析器没有返回可用的视频文件（可能是图文/付费/需要登录/超过大小限制）", 320);
    if (/larger than max-filesize|max-filesize/i.test(String((failure as any)?.message ?? ""))) {
      throw new HttpError(400, `视频超过大小上限 ${Math.round(opts.maxBytes / 1024 / 1024)}MB，未下载。可调大 REPLICA_MAX_UPLOAD_MB 或先用其他方式压缩。`);
    }
    throw new HttpError(400, `解析分享链接失败：${detail}`);
  }
  const infoName = entries.find((name) => /\.info\.json$/i.test(name));
  let info: any = {};
  if (infoName) {
    try {
      info = JSON.parse(await fs.readFile(path.join(workDir, infoName), "utf8"));
    } catch {
      info = {};
    }
  }
  let picked = media[0];
  try {
    if (info?._filename && media.includes(info._filename)) picked = info._filename;
    else {
      const stats = await Promise.all(media.map(async (name) => ({ name, size: (await fs.stat(path.join(workDir, name))).size })));
      stats.sort((a, b) => b.size - a.size);
      picked = stats[0].name;
    }
  } catch {
    /* keep first */
  }
  const rawTitle = typeof info?.title === "string" ? info.title.trim() : "";
  const title = rawTitle ? Array.from(rawTitle.replace(/\s+/g, " ")).slice(0, 100).join("").replace(/[：:，,。.！!？?、\s]+$/u, "") || undefined : undefined;
  const description = typeof info?.description === "string" ? info.description.slice(0, 20_000) : undefined;
  const author = typeof info?.uploader === "string" ? info.uploader.slice(0, 80) : typeof info?.channel === "string" ? info.channel.slice(0, 80) : undefined;
  const durationRaw = Number(info?.duration ?? 0);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : undefined;
  const ext = path.extname(picked) || ".mp4";
  const filePath = path.join(workDir, picked);
  return {
    filePath,
    title,
    originalName: `${baseName(title, info?.extractor_key ?? "share")}${ext}`,
    author,
    description,
    durationSec,
    extractor: typeof info?.extractor_key === "string" ? info.extractor_key.toLowerCase() : "yt-dlp",
    cleanupDir: workDir,
  };
}

function baseName(title: string | undefined, fallback: string): string {
  const clean = String(title ?? "")
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = Array.from(clean).slice(0, 60).join("").replace(/[：:，,。.！!？?、\s]+$/u, "");
  return base || `${String(fallback).toLowerCase() || "share"}-video`;
}
