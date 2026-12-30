import AdmZip from "adm-zip";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import { exportsRoot, projectDir, resolveInProject, saveProject } from "./store.ts";
import { ensureFreshPreview, renderBeatClips } from "./render.ts";
import { outputDimensions } from "./dimensions.ts";
import { buildOtio } from "./exporters/otio.ts";
import {
  buildBundleReadme,
  buildPromptsMarkdown,
  buildScriptMarkdown,
  buildShotlistCsv,
  buildSrt,
  buildStoryboardMarkdown,
} from "./exporters/docs.ts";
import { writeRemotionProject } from "./exporters/remotion.ts";
import { beatBgName, beatClipName, beatVoiceName, bgmName } from "./exporters/naming.ts";
import type { Project } from "../shared/types.ts";
import { errorMessage } from "./utils.ts";

type ProgressFn = (stage: string, progress: number) => void;

export function slugify(title: string, fallback: string): string {
  const ascii = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 40)
    .replace(/-+$/g, "");
  return ascii || fallback;
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export const EXPORT_FORMATS = [
  "Remotion 工程（React / TSX，逐帧可编辑）",
  "OpenTimelineIO 时间线（.otio）",
  "字幕（.srt）",
  "脚本与分镜表（Markdown）",
  "镜头清单（.csv）",
  "画面提示词（.md）",
  "规范工程文件（.json）",
  "压平预览成片（.mp4）",
  "背景 / 配音 / 无字分镜片段 / BGM 素材",
];

/**
 * Build the full editable export bundle and zip it.
 *
 * The bundle deliberately excludes the reference video and its keyframes:
 * only the user's new content, generated/uploaded assets and structure data
 * leave the studio.
 */
export async function runExport(project: Project, onProgress?: ProgressFn): Promise<void> {
  const exp = project.exportState;
  if (exp.status === "running") throw new Error("已有导出任务在进行中");
  exp.status = "running";
  exp.progress = 0;
  exp.stage = "准备导出";
  exp.error = undefined;

  const report = async (stage: string, pct: number) => {
    exp.stage = stage;
    exp.progress = Math.max(0, Math.min(99, Math.round(pct)));
    onProgress?.(stage, exp.progress);
    await saveProject(project);
  };

  try {
    if (project.remix.status !== "done" || !project.remix.beats.length) {
      throw new Error("还没有可导出的成片，请先生成焕新版本");
    }
    const beats = project.remix.beats;
    const { width, height } = outputDimensions(project);
    const slug = slugify(project.remix.title ?? project.title, `replica-${project.id.slice(-5)}`);
    const bundleName = `viralforge-${slug}`;
    const exportRoot = path.join(exportsRoot(), project.id);
    const bundleDir = path.join(exportRoot, bundleName);
    await fs.rm(bundleDir, { recursive: true, force: true });
    await fs.mkdir(bundleDir, { recursive: true });

    // 1) Fresh preview + beat clips (silent backgrounds for NLE timelines)
    await report("准备预览与分镜素材", 3);
    await ensureFreshPreview(project, (stage, pct) => {
      exp.stage = `预览：${stage}`;
      exp.progress = Math.max(3, Math.min(24, Math.round(3 + pct * 0.21)));
      onProgress?.(exp.stage, exp.progress);
    });
    await report("渲染分镜片段", 25);
    const clips = await renderBeatClips(project, (stage, pct) => {
      exp.stage = stage;
      exp.progress = Math.max(25, Math.min(50, Math.round(25 + (pct - 30) * 0.75)));
      onProgress?.(exp.stage, exp.progress);
    });

    // 2) Collect assets
    await report("整理画面、配音与工程文档", 53);
    const assetsDir = path.join(bundleDir, "assets");
    await fs.mkdir(assetsDir, { recursive: true });
    for (let i = 0; i < beats.length; i++) {
      const beat = beats[i];
      if (!beat.asset?.path) throw new Error(`第 ${i + 1} 镜缺少画面素材`);
      await fs.copyFile(resolveInProject(project.id, beat.asset.path), path.join(assetsDir, beatBgName(beat, i)));
      const voiceName = beatVoiceName(beat, i);
      if (voiceName && beat.voice?.path) {
        const voiceAbs = resolveInProject(project.id, beat.voice.path);
        if (await exists(voiceAbs)) await fs.copyFile(voiceAbs, path.join(assetsDir, voiceName));
      }
      const clip = clips[i];
      await fs.copyFile(clip.absPath, path.join(assetsDir, beatClipName(i)));
    }
    const bgm = bgmName(project);
    if (bgm && project.remix.bgm?.path) {
      const bgmAbs = resolveInProject(project.id, project.remix.bgm.path);
      if (await exists(bgmAbs)) await fs.copyFile(bgmAbs, path.join(assetsDir, bgm));
    }
    const previewAbs = resolveInProject(project.id, project.render.previewPath ?? "render/preview.mp4");
    await fs.copyFile(previewAbs, path.join(bundleDir, "preview.mp4"));
    const coverSrc = path.join(projectDir(project.id), "render/frame_01.png");
    if (await exists(coverSrc)) await fs.copyFile(coverSrc, path.join(bundleDir, "cover.png"));

    // 3) Timeline + docs
    await report("生成可编辑工程", 62);
    const otio = buildOtio(project, { fps: 30, width, height });
    await fs.writeFile(path.join(bundleDir, "timeline.otio"), JSON.stringify(otio, null, 2) + "\n", "utf8");
    await fs.writeFile(path.join(bundleDir, "captions.srt"), buildSrt(project), "utf8");
    await fs.writeFile(path.join(bundleDir, "script.md"), buildScriptMarkdown(project), "utf8");
    await fs.writeFile(path.join(bundleDir, "storyboard.md"), buildStoryboardMarkdown(project), "utf8");
    await fs.writeFile(path.join(bundleDir, "shotlist.csv"), buildShotlistCsv(project), "utf8");
    await fs.writeFile(path.join(bundleDir, "prompts.md"), buildPromptsMarkdown(project), "utf8");
    await fs.writeFile(path.join(bundleDir, "README.md"), buildBundleReadme(project), "utf8");

    // 4) Remotion project
    await report("生成 Remotion 工程", 78);
    await writeRemotionProject({
      bundleDir,
      project,
      width,
      height,
      fps: 30,
      bgmVolume: config.localBgmVolume,
    });

    // 5) project.json snapshot + zip
    const snapshot: Project = JSON.parse(JSON.stringify(project));
    snapshot.exportState = {
      status: "done",
      progress: 100,
      stage: "完成",
      filename: `${bundleName}.zip`,
      generatedAt: new Date().toISOString(),
      formats: EXPORT_FORMATS,
      sourceVersion: project.remix.updatedAt,
    };
    await fs.writeFile(path.join(bundleDir, "project.json"), JSON.stringify(snapshot, null, 2) + "\n", "utf8");

    await report("打包工程包", 91);
    const zipName = `${bundleName}.zip`;
    const zipPath = path.join(exportRoot, zipName);
    await fs.rm(zipPath, { force: true });
    const zip = new AdmZip();
    zip.addLocalFolder(bundleDir, bundleName);
    zip.writeZip(zipPath);
    const stat = await fs.stat(zipPath);

    exp.status = "done";
    exp.progress = 100;
    exp.stage = "完成";
    exp.error = undefined;
    exp.filename = zipName;
    exp.generatedAt = new Date().toISOString();
    exp.formats = EXPORT_FORMATS;
    exp.sourceVersion = project.remix.updatedAt;
    exp.sizeBytes = stat.size;
    onProgress?.(exp.stage, 100);
    await saveProject(project);
  } catch (err) {
    exp.status = "failed";
    exp.stage = "导出失败";
    exp.error = errorMessage(err);
    await saveProject(project).catch(() => undefined);
    throw err;
  }
}

export async function getExportZipPath(project: Project): Promise<string | undefined> {
  const file = project.exportState.filename;
  if (!file || project.exportState.status !== "done") return undefined;
  const safe = path.basename(file);
  if (safe !== file || !safe.endsWith(".zip")) return undefined;
  const zipPath = path.join(exportsRoot(), project.id, safe);
  return (await exists(zipPath)) ? zipPath : undefined;
}

export function exportFormatsForDisplay(): string[] {
  return [...EXPORT_FORMATS];
}
