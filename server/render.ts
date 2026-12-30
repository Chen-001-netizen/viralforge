import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import { projectDir, resolveInProject, saveProject } from "./store.ts";
import { renderPreviewFrame } from "./media.ts";
import { composeFramesVideo, renderLoopClip, round3, type ComposeAudio } from "./ffmpeg.ts";
import { outputDimensions } from "./dimensions.ts";
import { pad2 } from "../shared/meta.ts";
import type { Project } from "../shared/types.ts";
import { errorMessage } from "./utils.ts";

type ProgressFn = (stage: string, progress: number) => void;

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export interface BeatClip {
  index: number;
  relPath: string;
  absPath: string;
  startSec: number;
  endSec: number;
  durationSec: number;
}

/**
 * Render the flattened preview MP4 from the current remix beats: composed
 * frames + per-beat voice-over + looping BGM.
 */
export async function runRender(project: Project, onProgress?: ProgressFn): Promise<void> {
  const r = project.render;
  if (r.status === "running") throw new Error("已有渲染任务在进行中");
  r.status = "running";
  r.progress = 0;
  r.stage = "准备渲染";
  r.error = undefined;

  const report = async (stage: string, pct: number) => {
    r.stage = stage;
    r.progress = Math.max(0, Math.min(99, Math.round(pct)));
    onProgress?.(stage, r.progress);
    await saveProject(project);
  };

  try {
    if (project.remix.status !== "done" || !project.remix.beats.length) {
      throw new Error("还没有可渲染的成片，请先生成焕新版本");
    }
    const beats = project.remix.beats;
    const dir = projectDir(project.id);
    const renderDir = path.join(dir, "render");
    await fs.mkdir(renderDir, { recursive: true });
    const { width, height } = outputDimensions(project);
    const total = beats[beats.length - 1].endSec;
    const version = project.remix.updatedAt ?? "";
    await report("合成预览帧", 3);

    const frames: Array<{ file: string; durationSec: number }> = [];
    for (let i = 0; i < beats.length; i++) {
      const beat = beats[i];
      if (!beat.asset?.path) throw new Error(`第 ${i + 1} 镜缺少画面素材`);
      if (beat.asset.kind !== "image") throw new Error("当前版本仅支持图片素材作为镜头画面");
      const bgAbs = resolveInProject(project.id, beat.asset.path);
      if (!(await exists(bgAbs))) throw new Error(`第 ${i + 1} 镜的背景文件不存在，请重新生成或上传`);
      const frameAbs = path.join(renderDir, `frame_${pad2(i + 1)}.png`);
      await renderPreviewFrame({
        backgroundPath: bgAbs,
        outPath: frameAbs,
        width,
        height,
        index: i,
        total: beats.length,
        role: beat.role,
        headline: beat.headline,
        subtitle: beat.subtitle,
        accent: beat.accent,
      });
      frames.push({ file: path.basename(frameAbs), durationSec: Math.max(0.05, beat.endSec - beat.startSec) });
      r.progress = Math.round(3 + (40 * (i + 1)) / beats.length);
      await saveProject(project);
    }

    await report("混合音轨", 52);
    const audios: ComposeAudio[] = [];
    for (const beat of beats) {
      if (!beat.voice?.path) continue;
      const abs = resolveInProject(project.id, beat.voice.path);
      if (!(await exists(abs))) continue;
      audios.push({
        file: abs,
        startSec: beat.startSec,
        volume: 1,
        maxDurationSec: Math.max(0.05, beat.endSec - beat.startSec),
      });
    }
    if (project.remix.bgm?.path) {
      const abs = resolveInProject(project.id, project.remix.bgm.path);
      if (await exists(abs)) {
        audios.push({
          file: abs,
          startSec: 0,
          volume: config.localBgmVolume,
          maxDurationSec: total,
          loop: true,
        });
      }
    }

    await report("编码 MP4", 68);
    await composeFramesVideo({
      cwd: renderDir,
      frames,
      outPath: path.join(renderDir, "preview.mp4"),
      durationSec: round3(total),
      width,
      height,
      fps: 30,
      audios,
      crf: 21,
    });
    r.status = "done";
    r.progress = 100;
    r.stage = "完成";
    r.error = undefined;
    r.previewPath = "render/preview.mp4";
    r.previewUpdatedAt = new Date().toISOString();
    r.sourceVersion = version;
    onProgress?.(r.stage, 100);
    await saveProject(project);
  } catch (err) {
    r.status = "failed";
    r.stage = "渲染失败";
    r.error = errorMessage(err);
    await saveProject(project).catch(() => undefined);
    throw err;
  }
}

export function isPreviewFresh(project: Project): boolean {
  return (
    project.render.status === "done" &&
    Boolean(project.render.previewPath) &&
    project.render.sourceVersion === project.remix.updatedAt
  );
}

export async function ensureFreshPreview(project: Project, onProgress?: ProgressFn): Promise<void> {
  if (isPreviewFresh(project)) {
    const abs = resolveInProject(project.id, project.render.previewPath ?? "");
    if (await exists(abs)) return;
  }
  await runRender(project, (stage, pct) => onProgress?.(`预览：${stage}`, pct));
}

/** Render one silent H.264 clip per beat (background only) for NLE timelines. */
export async function renderBeatClips(project: Project, onProgress?: ProgressFn): Promise<BeatClip[]> {
  if (project.remix.status !== "done" || !project.remix.beats.length) throw new Error("还没有可导出的成片");
  const dir = projectDir(project.id);
  const clipsDir = path.join(dir, "render/clips");
  await fs.mkdir(clipsDir, { recursive: true });
  const { width, height } = outputDimensions(project);
  const out: BeatClip[] = [];
  const beats = project.remix.beats;
  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i];
    if (!beat.asset?.path) throw new Error(`第 ${i + 1} 镜缺少画面素材`);
    const bgAbs = resolveInProject(project.id, beat.asset.path);
    if (!(await exists(bgAbs))) throw new Error(`第 ${i + 1} 镜的背景文件不存在`);
    const relPath = `render/clips/beat_${pad2(i + 1)}.mp4`;
    const absPath = path.join(dir, relPath);
    await renderLoopClip({
      backgroundPath: bgAbs,
      outPath: absPath,
      width,
      height,
      durationSec: Math.max(0.2, beat.endSec - beat.startSec),
      fps: 30,
    });
    out.push({ index: i, relPath, absPath, startSec: beat.startSec, endSec: beat.endSec, durationSec: beat.endSec - beat.startSec });
    onProgress?.(`渲染分镜片段 ${i + 1}/${beats.length}`, 30 + Math.round((20 * (i + 1)) / beats.length));
  }
  return out;
}
