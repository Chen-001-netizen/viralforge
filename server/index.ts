import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { config } from "./config.ts";
import {
  HttpError,
  deleteProject,
  ensureDataDirs,
  listProjectSummaries,
  requireProject,
  resolveInProject,
  saveProject,
} from "./store.ts";
import { detectLocalTts, localTtsInfoSync } from "./ttsLocal.ts";
import { providersPublic } from "./providers.ts";
import { runAnalysis } from "./analysis.ts";
import { normalizeBrief, runGeneratePreview, runRegenerateBeat, runRemix } from "./remix.ts";
import { runRender } from "./render.ts";
import { getExportZipPath, runExport } from "./export.ts";
import { createProjectFromFile, createSampleProject } from "./ingest.ts";
import { importSharedLink } from "./share.ts";
import { createJob, getJob, hasRunningJob, runJob } from "./jobs.ts";
import { validateImageBuffer } from "./media.ts";
import { initModelSettings, connectModel, disconnectModel, getModelSettingsPublic } from "./settings.ts";
import type { BeatPatch, HealthInfo, ProjectPatch, RemixRequestMode } from "../shared/types.ts";
import { APP_VERSION } from "../shared/types.ts";
import { MOTION_LABELS, ROLE_ORDER, pad2 } from "../shared/meta.ts";
import type { Motion, RemixBrief } from "../shared/types.ts";
import { round3 } from "./ffmpeg.ts";
import { errorMessage } from "./utils.ts";

await ensureDataDirs();
await detectLocalTts();
initModelSettings();

const tmpDir = path.join(config.dataDir, "tmp");
await fs.mkdir(tmpDir, { recursive: true });

const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi"]);
const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

const uploadVideo = multer({
  dest: tmpDir,
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.mimetype.startsWith("video/") || VIDEO_EXTS.has(ext)) cb(null, true);
    else cb(new HttpError(400, "只支持视频文件（MP4 / MOV / WebM / MKV）"));
  },
});

const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new HttpError(400, "只支持 PNG / JPG / WebP 图片"));
  },
});

function fire(promise: Promise<unknown>, label: string): void {
  promise.catch((err) => {
    console.error(`[${label}] ${errorMessage(err)}`);
  });
}

function decodeName(name: string): string {
  try {
    const decoded = Buffer.from(name, "latin1").toString("utf8");
    return decoded.includes("\uFFFD") ? name : decoded;
  } catch {
    return name;
  }
}

function truthy(value: unknown): boolean {
  return ["true", "1", "on", "yes"].includes(String(value ?? "").trim().toLowerCase());
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").replace(/\r/g, "").trim().slice(0, max);
}

async function safeRm(file: string | undefined): Promise<void> {
  if (file) await fs.rm(file, { force: true }).catch(() => undefined);
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

/* ------------------------------------------------------------------ */
/* Health + providers                                                  */
/* ------------------------------------------------------------------ */

app.get("/api/health", (_req, res) => {
  const local = localTtsInfoSync();
  const pub = providersPublic();
  const health: HealthInfo = {
    ok: true,
    version: APP_VERSION,
    ffmpeg: true,
    providers: {
      llm: pub.llm,
      image: pub.image,
      tts: pub.tts,
      asr: pub.asr,
      localTts: { available: local.available, voice: local.voice, culture: local.culture },
    },
    limits: { maxUploadMb: config.maxUploadMb, maxBeats: config.maxBeats },
    sampleAvailable: fsSync.existsSync(path.join(config.samplesDir, "sample-viral.mp4")),
    repoUrl: config.repoUrl || null,
  };
  res.json(health);
});

/* ------------------------------------------------------------------ */
/* Model connection settings (in-app, no .env editing needed)          */
/* ------------------------------------------------------------------ */

app.get("/api/settings/models", (_req, res) => {
  res.json(getModelSettingsPublic());
});

app.put("/api/settings/models", async (req, res) => {
  const state = await connectModel((req.body ?? {}) as Record<string, unknown>);
  res.json(state);
});

app.delete("/api/settings/models", async (_req, res) => {
  res.json(await disconnectModel());
});

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

app.get("/api/projects", async (_req, res) => {
  res.json({ projects: await listProjectSummaries() });
});

app.post("/api/projects", uploadVideo.single("video"), async (req, res) => {
  const file = req.file;
  try {
    if (!file) throw new HttpError(400, "没有收到视频文件");
    if (!truthy(req.body.rights)) {
      await safeRm(file.path);
      throw new HttpError(400, "请先勾选确认：你拥有或已获授权使用该参考视频");
    }
    const project = await createProjectFromFile(file.path, {
      kind: "upload",
      originalName: decodeName(file.originalname),
      title: cleanText(req.body.title, 100),
      referenceText: cleanText(req.body.referenceText, 20_000),
      rightsAcknowledged: true,
    });
    fire(runAnalysis(project), "analysis");
    res.status(201).json({ projectId: project.id, project });
  } catch (err) {
    await safeRm(file?.path);
    throw err;
  }
});

app.post("/api/projects/sample", async (req, res) => {
  const project = await createSampleProject({
    title: cleanText(req.body?.title, 100) || undefined,
    referenceText: cleanText(req.body?.referenceText, 20_000) || undefined,
  });
  fire(runAnalysis(project), "analysis");
  res.status(201).json({ projectId: project.id, project });
});

app.post("/api/projects/from-url", async (req, res) => {
  const shareText = String(req.body?.shareText ?? req.body?.url ?? "").trim();
  if (!truthy(req.body?.rightsAcknowledgement ?? req.body?.rights)) {
    throw new HttpError(400, "请先勾选确认：你拥有或已获授权使用该参考视频");
  }
  if (!shareText) throw new HttpError(400, "请粘贴分享链接或整段分享文案");
  let imported: Awaited<ReturnType<typeof importSharedLink>> | undefined;
  try {
    imported = await importSharedLink(shareText, {
      maxBytes: config.maxUploadMb * 1024 * 1024,
      maxHeight: config.shareMaxHeight,
    });
    const originalName = imported.originalName || "shared-video.mp4";
    const project = await createProjectFromFile(imported.filePath, {
      kind: "url",
      originalName,
      title: cleanText(req.body?.title, 100) || cleanText(imported.title, 100),
      referenceText: cleanText(req.body?.referenceText, 20_000),
      rightsAcknowledged: true,
    });
    if (imported.cleanupDir) {
      await fs.rm(imported.cleanupDir, { recursive: true, force: true }).catch(() => undefined);
    }
    fire(runAnalysis(project), "analysis");
    res.status(201).json({ projectId: project.id, project });
  } catch (err) {
    if (imported) {
      await safeRm(imported.filePath);
      if (imported.cleanupDir) await fs.rm(imported.cleanupDir, { recursive: true, force: true }).catch(() => undefined);
    }
    throw err;
  }
});

app.get("/api/projects/:id", async (req, res) => {
  res.json(await requireProject(String(req.params.id)));
});

app.delete("/api/projects/:id", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status === "running" || project.analysis.status === "running") {
    throw new HttpError(409, "项目正在处理任务，请稍后再删除");
  }
  await deleteProject(project.id);
  res.json({ ok: true });
});

app.post("/api/projects/:id/analyze", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.analysis.status === "running") throw new HttpError(409, "正在拆解中");
  if (project.remix.status === "running") throw new HttpError(409, "正在生成成片，请稍后再试");
  if (project.remix.status === "done") throw new HttpError(409, "已生成成片；如需重新拆解，请新建一个项目（避免覆盖你的编辑）");
  project.analysis.status = "pending";
  project.analysis.progress = 0;
  project.analysis.stage = "等待重新拆解";
  project.analysis.error = undefined;
  project.analysis.warnings = [];
  project.reference.beats = [];
  project.remix = { status: "none", progress: 0, stage: "", beats: [], warnings: [] };
  project.render = { status: "none", progress: 0, stage: "" };
  project.exportState = { status: "none", progress: 0, stage: "" };
  await saveProject(project);
  fire(runAnalysis(project), "analysis");
  res.json({ ok: true });
});

app.patch("/api/projects/:id", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status === "running") throw new HttpError(409, "正在生成成片，请等待完成后再编辑");
  const patch = (req.body ?? {}) as ProjectPatch;

  if (typeof patch.title === "string") {
    const title = patch.title.replace(/\s+/g, " ").trim().slice(0, 100);
    if (!title) throw new HttpError(400, "项目标题不能为空");
    project.title = title;
  }

  if (patch.order !== undefined || patch.beats !== undefined) {
    if (project.remix.status !== "done" || !project.remix.beats.length) {
      throw new HttpError(400, "当前项目还没有可编辑的成片");
    }
    let beats = [...project.remix.beats];
    if (patch.order !== undefined) {
      if (!Array.isArray(patch.order) || patch.order.length !== beats.length) {
        throw new HttpError(400, "镜头顺序数据不完整");
      }
      const byId = new Map(beats.map((b) => [b.id, b]));
      const ordered = patch.order.map((bid) => byId.get(String(bid)));
      if (ordered.some((b) => !b) || new Set(patch.order).size !== beats.length) {
        throw new HttpError(400, "镜头顺序包含无效的镜头");
      }
      beats = ordered as typeof beats;
    }
    const edits = new Map<string, BeatPatch>();
    if (Array.isArray(patch.beats)) {
      for (const item of patch.beats) {
        if (item && typeof item.id === "string") edits.set(item.id, item);
      }
    }
    const durations = beats.map((beat) => {
      const edit = edits.get(beat.id);
      const original = Math.max(0.3, beat.endSec - beat.startSec);
      if (edit && edit.durationSec !== undefined) {
        const d = Number(edit.durationSec);
        if (!Number.isFinite(d)) throw new HttpError(400, "镜头时长必须是数字");
        return Math.min(30, Math.max(0.4, Math.round(d * 1000) / 1000));
      }
      return original;
    });
    let cursor = 0;
    beats.forEach((beat, i) => {
      const edit = edits.get(beat.id);
      beat.index = i;
      beat.startSec = round3(cursor);
      cursor += durations[i];
      beat.endSec = round3(cursor);
      if (!edit) return;
      if (typeof edit.role === "string" && (ROLE_ORDER as string[]).includes(edit.role)) beat.role = edit.role;
      if (typeof edit.headline === "string" && edit.headline.trim()) beat.headline = cleanText(edit.headline, 120);
      if (typeof edit.subtitle === "string") beat.subtitle = cleanText(edit.subtitle, 160);
      if (typeof edit.narration === "string") beat.narration = cleanText(edit.narration, 500);
      if (typeof edit.visualPrompt === "string" && edit.visualPrompt.trim()) beat.visualPrompt = cleanText(edit.visualPrompt, 1200);
      if (typeof edit.description === "string") beat.description = cleanText(edit.description, 400);
      if (typeof edit.motion === "string" && edit.motion in MOTION_LABELS) beat.motion = edit.motion as Motion;
      if (typeof edit.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(edit.accent)) beat.accent = edit.accent.toLowerCase();
    });
    project.remix.beats = beats;
    project.remix.updatedAt = new Date().toISOString();
  }

  await saveProject(project);
  res.json(project);
});

/* ------------------------------------------------------------------ */
/* Remix + edit                                                        */
/* ------------------------------------------------------------------ */

app.post("/api/projects/:id/remix", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.analysis.status !== "done") throw new HttpError(409, "参考视频尚未拆解完成");
  if (project.remix.status === "running") throw new HttpError(409, "正在生成中，请稍候");
  const body = (req.body ?? {}) as { brief?: Partial<RemixBrief>; mode?: RemixRequestMode };
  const brief = normalizeBrief(body.brief);
  const mode: RemixRequestMode = ["auto", "local", "ai"].includes(String(body.mode)) ? (body.mode as RemixRequestMode) : "auto";
  fire(runRemix(project, brief, mode), "remix");
  res.status(202).json({ ok: true });
});

app.post("/api/projects/:id/beats/:beatId/regenerate", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status !== "done") throw new HttpError(409, "当前没有可编辑的成片");
  const beat = project.remix.beats.find((b) => b.id === String(req.params.beatId));
  if (!beat) throw new HttpError(404, "找不到这个镜头");
  if (hasRunningJob(project.id, "regenerate") || hasRunningJob(project.id, "preview")) {
    throw new HttpError(409, "正在生成某个镜头，请稍候");
  }
  const rewriteCopy = Boolean(req.body?.rewriteCopy);
  if (rewriteCopy && !config.providers.llm.enabled) throw new HttpError(400, "未配置文本模型（REPLICA_LLM_*），无法改写文案");
  const instruction = cleanText(req.body?.instruction, 300);
  const job = createJob(project.id, "regenerate");
  runJob(job, async (progress) => {
    await runRegenerateBeat(project, beat.id, { rewriteCopy, instruction }, (stage, pct) => progress(stage, pct));
  });
  res.status(202).json({ jobId: job.id });
});

app.post("/api/projects/:id/beats/:beatId/generate-preview", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status !== "done") throw new HttpError(409, "当前没有可编辑的成片");
  const beat = project.remix.beats.find((b) => b.id === String(req.params.beatId));
  if (!beat) throw new HttpError(404, "找不到这个镜头");
  if (hasRunningJob(project.id, "regenerate") || hasRunningJob(project.id, "preview")) {
    throw new HttpError(409, "正在生成某个镜头，请稍候");
  }
  const job = createJob(project.id, "preview");
  runJob(job, async (progress) => {
    await runGeneratePreview(project, beat.id, (stage, pct) => progress(stage, pct));
  });
  res.status(202).json({ jobId: job.id });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = getJob(String(req.params.id));
  if (!job) throw new HttpError(404, "任务不存在或已过期");
  res.json(job);
});

app.post("/api/projects/:id/upload-asset", uploadImage.single("image"), async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status !== "done") throw new HttpError(409, "当前没有可编辑的成片");
  const beatId = String(req.body?.beatId ?? "");
  const beat = project.remix.beats.find((b) => b.id === beatId);
  if (!beat) throw new HttpError(404, "找不到这个镜头");
  if (!req.file) throw new HttpError(400, "没有收到图片");
  let dims: { width: number; height: number };
  try {
    dims = await validateImageBuffer(req.file.buffer);
  } catch {
    throw new HttpError(400, "图片无法解码，请换一张 PNG / JPG / WebP");
  }
  const ext = req.file.mimetype === "image/png" ? ".png" : req.file.mimetype === "image/webp" ? ".webp" : ".jpg";
  const rel = `remix/beat_${pad2(beat.index + 1)}_bg${ext}`;
  await fs.mkdir(path.join(resolveInProject(project.id, "remix")), { recursive: true });
  await fs.writeFile(resolveInProject(project.id, rel), req.file.buffer);
  beat.asset = {
    kind: "image",
    path: rel,
    provider: "upload",
    mime: req.file.mimetype,
    prompt: undefined,
    updatedAt: new Date().toISOString(),
    note: "你上传的替换素材",
    width: dims.width,
    height: dims.height,
  };
  project.remix.updatedAt = new Date().toISOString();
  await saveProject(project);
  res.json(project);
});

/* ------------------------------------------------------------------ */
/* Render + export                                                     */
/* ------------------------------------------------------------------ */

app.post("/api/projects/:id/render", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status !== "done") throw new HttpError(409, "还没有可渲染的成片");
  if (project.render.status === "running") throw new HttpError(409, "正在渲染中");
  fire(runRender(project), "render");
  res.status(202).json({ ok: true });
});

app.post("/api/projects/:id/export", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  if (project.remix.status !== "done") throw new HttpError(409, "还没有可导出的成片");
  if (project.exportState.status === "running") throw new HttpError(409, "正在打包中");
  fire(runExport(project), "export");
  res.status(202).json({ ok: true });
});

app.get("/api/projects/:id/export/download", async (req, res) => {
  const project = await requireProject(String(req.params.id));
  const zipPath = await getExportZipPath(project);
  if (!zipPath) throw new HttpError(404, "还没有可下载的工程包，请先导出");
  res.download(zipPath, project.exportState.filename ?? path.basename(zipPath));
});

/* ------------------------------------------------------------------ */
/* Static media + web app                                              */
/* ------------------------------------------------------------------ */

app.use(
  "/media/projects",
  (req, res, next) => {
    let decoded = req.path;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      // Malformed escapes: let the deny check below reject on the raw path.
    }
    if (/project\.json|settings\.json|\.tmp$|\.ps1$|\.ts$/i.test(decoded)) {
      res.status(404).end();
      return;
    }
    next();
  },
  // Only project media is public. Model keys (data/settings.json), exports,
  // temporary downloads and the yt-dlp binary live outside this mount.
  express.static(path.join(config.dataDir, "projects"), { index: false, fallthrough: false, etag: true, maxAge: 0 }),
);

const webIndex = path.join(config.webDist, "index.html");
if (fsSync.existsSync(webIndex)) {
  app.use(express.static(config.webDist, { index: false, maxAge: 0 }));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api") && !req.path.startsWith("/media")) {
      res.sendFile(webIndex);
      return;
    }
    next();
  });
} else {
  app.get("/", (_req, res) => {
    res
      .type("text/plain; charset=utf-8")
      .send("ViralForge API 正在运行。\n开发模式：另开终端运行 `pnpm dev:web` 并访问 http://127.0.0.1:5173\n生产模式：先 `pnpm build` 再访问本端口。");
  });
}

app.use("/api", (_req, _res, next) => {
  next(new HttpError(404, "接口不存在"));
});

app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;
  let status = 500;
  let message = "服务器内部错误";
  if (err instanceof HttpError) {
    status = err.status;
    message = err.message;
  } else if (err?.code === "LIMIT_FILE_SIZE") {
    status = 413;
    message = `文件超过大小上限（${config.maxUploadMb}MB）`;
  } else if (err?.name === "MulterError") {
    status = 400;
    message = `上传失败：${err.message}`;
  } else if (err?.type === "entity.too.large") {
    status = 413;
    message = "请求体过大";
  } else if (err?.type === "entity.parse.failed") {
    status = 400;
    message = "请求 JSON 格式不正确";
  } else if (err?.message) {
    message = String(err.message);
  }
  if (status >= 500) console.error(`[http ${req.method} ${req.path}]`, err);
  res.status(status).json({ error: message });
});

app.listen(config.port, config.host, () => {
  console.log("");
  console.log("  ViralForge · 爆款复刻工坊");
  console.log(`  API     http://${config.host}:${config.port}`);
  if (fsSync.existsSync(webIndex)) console.log(`  Studio  http://${config.host}:${config.port}`);
  else console.log("  Studio  开发模式请运行 pnpm dev:web（http://127.0.0.1:5173）");
  console.log(`  Data    ${config.dataDir}`);
  console.log("");
});
