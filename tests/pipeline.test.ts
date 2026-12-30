import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import AdmZip from "adm-zip";

// Isolate this integration run from any developer `.env` and from the real data dir.
for (const key of Object.keys(process.env)) {
  if (key.startsWith("REPLICA_")) delete process.env[key];
}
const testDataDir = path.join(process.cwd(), "data", `test-${Date.now()}-${process.pid}`);
process.env.REPLICA_DATA_DIR = testDataDir;
process.env.REPLICA_LOCAL_BGM = "on";

const { createSampleProject } = await import("../server/ingest.ts");
const { runAnalysis } = await import("../server/analysis.ts");
const { runGeneratePreview, runRegenerateBeat, runRemix } = await import("../server/remix.ts");
const { runRender } = await import("../server/render.ts");
const { getExportZipPath, runExport } = await import("../server/export.ts");
const { probeVideo } = await import("../server/ffmpeg.ts");

const noop = () => undefined;

after(async () => {
  await fs.rm(testDataDir, { recursive: true, force: true }).catch(() => undefined);
});

test("sample → analysis → local remix → regenerate → render → editable export", { timeout: 300_000 }, async () => {
  const project = await createSampleProject({ title: "集成测试工程" });
  assert.equal(project.source.kind, "sample");
  assert.equal(project.source.aspect, "9:16");
  assert.equal(project.source.width, 720);
  assert.ok(project.source.durationSec > 20);

  await runAnalysis(project);
  assert.equal(project.analysis.status, "done");
  assert.equal(project.analysis.transcriptSource, "sample");
  assert.equal(project.analysis.usedLLM, false);
  assert.equal(project.reference.beats.length, 7, "the 7-scene sample should be cut into 7 beats");
  assert.equal(project.reference.beats[0].role, "hook");
  assert.equal(project.reference.beats[6].role, "cta");
  assert.ok(project.reference.beats[0].originalText.includes("播放量上不去"));
  assert.ok(project.analysis.styleTags.length >= 3);
  assert.ok(project.analysis.dominantColors.length >= 3);
  for (const beat of project.reference.beats) {
    const keyframe = path.join(testDataDir, "projects", project.id, beat.keyframe);
    const stat = await fs.stat(keyframe);
    assert.ok(stat.size > 500, "each beat has a keyframe on disk");
    assert.ok(beat.palette.length >= 3);
  }

  const brief = {
    topic: "独立开发者的记账 App",
    audience: "刚开始做自由职业的人",
    sellingPoints: "自动归类每一笔流水\n三分钟看清本月现金流\n导出报税需要的表格",
    tone: "干脆、有冲击力",
    cta: "评论区领取试用链接",
  };
  await runRemix(project, brief, "local");
  assert.equal(project.remix.status, "done");
  assert.equal(project.remix.mode, "local");
  assert.equal(project.remix.beats.length, 7);
  const hasVoice = project.remix.beats.some((b) => b.voice);
  if (!hasVoice) {
    assert.ok(project.remix.warnings.some((w) => w.includes("配音引擎")), "without a TTS engine the user should be told why there is no voice");
  }
  const allCopy = project.remix.beats.map((b) => `${b.headline} ${b.subtitle} ${b.narration}`).join("\n");
  assert.ok(!allCopy.includes("播放量上不去"), "remix must not copy the reference narration");
  assert.ok(allCopy.includes("独立开发者的记账 App"));

  for (const [i, beat] of project.remix.beats.entries()) {
    assert.ok(beat.asset, `beat ${i + 1} has a background asset`);
    const assetAbs = path.join(testDataDir, "projects", project.id, beat.asset!.path);
    const stat = await fs.stat(assetAbs);
    assert.ok(stat.size > 1000);
    assert.equal(beat.asset!.provider, "local-demo");
    if (beat.voice) {
      const voiceStat = await fs.stat(path.join(testDataDir, "projects", project.id, beat.voice.path));
      assert.ok(voiceStat.size > 500, "voice file should exist");
      assert.ok((beat.voice.durationSec ?? 0) <= beat.endSec - beat.startSec + 0.15, "voice should fit its beat");
    }
    if (i > 0) assert.equal(beat.startSec, project.remix.beats[i - 1].endSec);
  }
  assert.equal(allCopy.includes("自动归类每一笔流水"), true, "selling points should be used");

  // Image-only preview generation refreshes the visual without touching voice or timing.
  const previewTarget = project.remix.beats[1];
  const oldPreviewAssetAt = previewTarget.asset!.updatedAt;
  const previewVoiceBefore = structuredClone(previewTarget.voice);
  const previewEndBefore = previewTarget.endSec;
  await runGeneratePreview(project, previewTarget.id);
  assert.notEqual(project.remix.beats[1].asset!.updatedAt, oldPreviewAssetAt, "preview should update the asset");
  assert.deepEqual(project.remix.beats[1].voice, previewVoiceBefore, "preview must not re-voice the beat");
  assert.equal(project.remix.beats[1].endSec, previewEndBefore, "preview must not change timing");
  assert.equal(project.remix.beats[1].asset!.prompt, project.remix.beats[1].visualPrompt);

  // Single beat regeneration updates the asset and keeps the timeline contiguous.
  const target = project.remix.beats[2];
  const oldAssetAt = target.asset!.updatedAt;
  await runRegenerateBeat(project, target.id, {});
  assert.equal(project.remix.status, "done");
  assert.notEqual(project.remix.beats[2].asset!.updatedAt, oldAssetAt);
  for (let i = 1; i < project.remix.beats.length; i++) {
    assert.ok(Math.abs(project.remix.beats[i].startSec - project.remix.beats[i - 1].endSec) < 0.002);
  }

  await runRender(project);
  assert.equal(project.render.status, "done");
  assert.equal(project.render.sourceVersion, project.remix.updatedAt);
  const previewAbs = path.join(testDataDir, "projects", project.id, project.render.previewPath!);
  const info = await probeVideo(previewAbs);
  assert.equal(info.width, 720);
  assert.equal(info.height, 1280);
  const timelineEnd = project.remix.beats[project.remix.beats.length - 1].endSec;
  assert.ok(Math.abs(info.durationSec - timelineEnd) < 1.2, `preview duration ${info.durationSec}s vs timeline ${timelineEnd}s`);
  assert.ok(info.hasAudio);

  await runExport(project);
  assert.equal(project.exportState.status, "done");
  assert.equal(project.exportState.sourceVersion, project.remix.updatedAt);
  assert.ok(project.exportState.formats && project.exportState.formats.length >= 6);
  const zipPath = await getExportZipPath(project);
  assert.ok(zipPath, "zip should exist");
  const zip = new AdmZip(zipPath!);
  const names = new Set(zip.getEntries().map((e) => e.entryName.replace(/\\/g, "/")));
  const prefix = "viralforge-";
  const find = (suffix: string) => [...names].find((n) => n.startsWith(prefix) && n.endsWith(suffix));
  for (const required of [
    "/remotion/src/Replica.tsx",
    "/remotion/src/timeline.ts",
    "/remotion/package.json",
    "/remotion/EDITING.md",
    "/timeline.otio",
    "/captions.srt",
    "/script.md",
    "/storyboard.md",
    "/shotlist.csv",
    "/prompts.md",
    "/project.json",
    "/preview.mp4",
    "/cover.png",
    "/README.md",
    "/assets/beat_01.mp4",
    "/assets/beat_01_bg.png",
    "/assets/bgm.mp3",
  ]) {
    assert.ok(find(required), `zip should contain *${required}`);
  }
  if (hasVoice) {
    const voiceName = path.basename(project.remix.beats.find((b) => b.voice)!.voice!.path);
    assert.ok(find(`/assets/${voiceName}`), "zip should contain the generated voice-over");
  }
  // No reference media in the export bundle.
  assert.ok(![...names].some((n) => n.includes("reference/") || n.endsWith("source/video.mp4")), "bundle must not contain reference footage");
  const entry = (suffix: string) => zip.getEntry(find(suffix)!)!;
  const otio = JSON.parse(entry("/timeline.otio").getData().toString("utf8"));
  assert.equal(otio.OTIO_SCHEMA, "Timeline.1");
  assert.equal(otio.tracks.children[0].children.length, 7);
  const timelineTs = entry("/remotion/src/timeline.ts").getData().toString("utf8");
  assert.ok(timelineTs.includes('export const timeline: TimelineData ='));
  assert.ok(timelineTs.includes(project.remix.beats[0].headline.split("\n")[0]));
  const projectJson = JSON.parse(entry("/project.json").getData().toString("utf8"));
  assert.equal(projectJson.remix.beats.length, 7);
  const srt = entry("/captions.srt").getData().toString("utf8");
  assert.ok(srt.includes("评论区领取试用链接"));
});
