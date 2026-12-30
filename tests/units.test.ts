import { test } from "node:test";
import assert from "node:assert/strict";
import { assignSegmentsToBeats, assignTextToBeats, buildBeatBoundaries, guessRoles } from "../server/analysis.ts";
import {
  fitNarration,
  localScript,
  normalizeBrief,
  reflowWithVoiceFit,
  splitSellingPoints,
} from "../server/remix.ts";
import {
  buildScriptMarkdown,
  buildShotlistCsv,
  buildSrt,
  buildStoryboardMarkdown,
  srtTime,
  splitCues,
} from "../server/exporters/docs.ts";
import { buildOtio } from "../server/exporters/otio.ts";
import { slugify } from "../server/export.ts";
import { PROJECT_SCHEMA, type Project, type RemixBeat, type RemixBrief } from "../shared/types.ts";

const BRIEF: RemixBrief = {
  topic: "独立开发者的记账 App",
  audience: "刚开始做自由职业的人",
  sellingPoints: "自动归类每一笔流水\n三分钟看清本月现金流\n导出报税需要的表格",
  tone: "干脆、有冲击力",
  cta: "评论区领取试用链接",
};

function beat(role: RemixBeat["role"], index: number, start: number, end: number): RemixBeat {
  const bases: Record<string, [string, string, string]> = {
    hook: ["账算不清？", "先别急着换工具", "账算不清，先别急着换工具。"],
    context: ["问题不在记性", "而在于方法", "问题不在记性，而在于方法。"],
    point: ["自动归类流水", "省下每天对账的时间", "第一点，自动归类每一笔流水。"],
    proof: ["三分钟看清现金流", "心中有数", "三分钟就能看清本月现金流。"],
    cta: ["评论区领取试用", "现在开始", "评论区领取试用链接。"],
  };
  const [headline, subtitle, narration] = bases[role] ?? bases.point;
  return {
    id: `rem_0${index + 1}`,
    refBeatId: `ref_0${index + 1}`,
    index,
    startSec: start,
    endSec: end,
    role,
    headline,
    subtitle,
    narration,
    visualPrompt: "竖版主视觉，干净的工作台，暖色灯光，画面中不要出现文字。",
    description: "测试镜头",
    motion: "zoom-in",
    accent: "#ff5c35",
    asset: { kind: "image", path: `remix/beat_0${index + 1}_bg.png`, provider: "local-demo", updatedAt: "2026-01-01T00:00:00.000Z" },
    voice: { kind: "audio", path: `remix/beat_0${index + 1}_voice.wav`, provider: "test", updatedAt: "2026-01-01T00:00:00.000Z", durationSec: end - start - 0.2, forText: narration },
  };
}

function fixtureProject(): Project {
  const beats = [beat("hook", 0, 0, 2.4), beat("point", 1, 2.4, 5.4), beat("cta", 2, 5.4, 8.0)];
  const refBeats = beats.map((b, i) => ({
    id: `ref_0${i + 1}`,
    index: i,
    startSec: b.startSec,
    endSec: b.endSec,
    role: b.role,
    roleReason: "test",
    keyframe: `reference/beat_0${i + 1}.jpg`,
    palette: ["#ff5c35", "#8b7cff", "#d8ff4f", "#4dd6c1"],
    description: "测试参考镜头",
    originalText: "这是参考视频的原口播，绝不能被直接复制进新脚本。",
    energy: 0.6,
  }));
  return {
    schema: PROJECT_SCHEMA,
    id: "ptest0001",
    title: "测试工程",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    source: {
      kind: "upload",
      name: "test.mp4",
      videoPath: "source/video.mp4",
      durationSec: 8,
      width: 720,
      height: 1280,
      fps: 30,
      hasAudio: true,
      sizeBytes: 12345,
      rightsAcknowledged: true,
      aspect: "9:16",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    analysis: {
      status: "done",
      progress: 100,
      stage: "完成",
      styleTags: ["9:16", "快节奏"],
      dominantColors: ["#ff5c35", "#8b7cff"],
      summary: "测试摘要",
      hookAnalysis: "测试钩子分析",
      originalText: "这是参考视频的原口播，绝不能被直接复制进新脚本。",
      transcriptSource: "user",
      warnings: [],
    },
    reference: { beats: refBeats },
    remix: {
      status: "done",
      progress: 100,
      stage: "完成",
      mode: "local",
      brief: BRIEF,
      title: "测试标题",
      caption: "测试发布文案 #测试",
      beats,
      warnings: [],
      updatedAt: "2026-01-01T00:00:01.000Z",
      bgm: {
        kind: "audio",
        path: "remix/bgm.mp3",
        provider: "local-synth",
        updatedAt: "2026-01-01T00:00:01.000Z",
        durationSec: 8.2,
        moodLabel: "暖色合成器 · 108 BPM",
        bpm: 108,
      },
    },
    render: { status: "none", progress: 0, stage: "" },
    exportState: { status: "none", progress: 0, stage: "" },
  };
}

test("guessRoles produces a hook → body → CTA arc for every length", () => {
  assert.deepEqual(guessRoles(1), ["hook"]);
  assert.deepEqual(guessRoles(3), ["hook", "point", "cta"]);
  assert.deepEqual(guessRoles(7), ["hook", "context", "problem", "point", "twist", "proof", "cta"]);
  for (let n = 8; n <= 16; n++) {
    const roles = guessRoles(n);
    assert.equal(roles.length, n);
    assert.equal(roles[0], "hook");
    assert.equal(roles[n - 1], "cta");
    assert.ok(roles.slice(1, -1).every((r) => r !== "hook" && r !== "cta"));
  }
});

test("buildBeatBoundaries returns contiguous segments and respects limits", () => {
  const even = buildBeatBoundaries([], 10, { minShotSec: 0.8, maxBeats: 6 });
  assert.ok(even.length >= 2 && even.length <= 6);
  assert.equal(even[0].startSec, 0);
  assert.ok(Math.abs(even[even.length - 1].endSec - 10) < 0.002);
  for (let i = 1; i < even.length; i++) assert.equal(even[i].startSec, even[i - 1].endSec);

  const tiny = buildBeatBoundaries([1.0, 1.3, 1.7, 3.0, 3.2, 6.5], 10, { minShotSec: 0.9, maxBeats: 5 });
  assert.ok(tiny.length <= 5);
  assert.equal(tiny[0].startSec, 0);
  assert.ok(Math.abs(tiny[tiny.length - 1].endSec - 10) < 0.002);
  for (let i = 1; i < tiny.length; i++) {
    assert.equal(tiny[i].startSec, tiny[i - 1].endSec);
    assert.ok(tiny[i].endSec - tiny[i].startSec >= 0.89);
  }

  const short = buildBeatBoundaries([], 2, { minShotSec: 0.8, maxBeats: 10 });
  assert.deepEqual(short, [{ startSec: 0, endSec: 2 }]);
});

test("transcript mapping: one line per beat, otherwise spread proportionally", () => {
  const beats = [{ startSec: 0, endSec: 2 }, { startSec: 2, endSec: 5 }, { startSec: 5, endSec: 7 }];
  assert.deepEqual(assignTextToBeats("第一句。\n第二句。\n第三句。", beats), ["第一句。", "第二句。", "第三句。"]);
  const merged = assignTextToBeats("第一句。\n第二句。\n第三句。\n第四句。\n第五句。\n第六句。", beats);
  assert.equal(merged.length, 3);
  assert.ok(merged.every((s) => s.length > 0));
  assert.ok(merged.join("").includes("第六句"));
  assert.deepEqual(assignSegmentsToBeats([{ start: 2.5, end: 3.2, text: "你好" }], beats), ["", "你好", ""]);
});

test("brief normalisation and selling-point splitting", () => {
  assert.throws(() => normalizeBrief({ topic: "   " }));
  const norm = normalizeBrief({ topic: "  新工具  ", cta: "" });
  assert.equal(norm.topic, "新工具");
  assert.equal(norm.cta, "关注我，了解更多");
  assert.deepEqual(splitSellingPoints("1. 自动归类\n- 三分钟看清现金流；导出表格"), ["自动归类", "三分钟看清现金流", "导出表格"]);
});

test("fitNarration keeps the longest variant that fits the beat", () => {
  const candidates = ["短句。", "这是一个中等长度的句子，用来测试时长。", "这是一个非常非常长的句子，肯定放不进两秒钟的镜头里面。"];
  assert.equal(fitNarration(candidates, 2), "短句。");
  assert.equal(fitNarration(candidates, 10), candidates[2]);
});

test("local copy is original: it never copies the reference transcript", () => {
  const project = fixtureProject();
  const script = localScript(project, BRIEF);
  assert.equal(script.beats.length, 3);
  const all = [script.title, script.caption, ...script.beats.flatMap((b) => [b.headline, b.subtitle, b.narration, b.description])].join("\n");
  assert.ok(!all.includes("绝不能被直接复制"));
  assert.ok(!all.includes("参考视频的原口播"));
  assert.ok(all.includes("独立开发者的记账 App"));
  for (const b of script.beats) {
    assert.ok(b.headline.trim().length > 0);
    assert.ok(b.narration.trim().length > 0);
    assert.ok(b.visualPrompt.includes("不要出现任何文字"));
    assert.ok(["zoom-in", "zoom-out", "pan-left", "pan-right", "static"].includes(b.motion));
  }
  assert.ok(script.caption.includes("#"));
});

test("reflowWithVoiceFit only extends beats when voice-over needs more room", () => {
  const beats = [beat("hook", 0, 0, 2), beat("point", 1, 2, 4)];
  beats[0].voice!.durationSec = 2.8;
  reflowWithVoiceFit(beats);
  assert.ok(beats[0].endSec >= 2.92 - 0.001);
  assert.equal(beats[1].startSec, beats[0].endSec);
  assert.equal(beats[1].index, 1);
  const unchanged = [beat("hook", 0, 0, 2), beat("point", 1, 2, 4)];
  reflowWithVoiceFit(unchanged);
  assert.deepEqual(unchanged.map((b) => [b.startSec, b.endSec]), [[0, 2], [2, 4]]);
});

test("SRT timestamps, cue splitting and subtitle export", () => {
  assert.equal(srtTime(0), "00:00:00,000");
  assert.equal(srtTime(65.5), "00:01:05,500");
  assert.ok(srtTime(3661.042) === "01:01:01,042");
  const chunks = splitCues("第一句话说完了，第二句话也说完。第三句。", 12);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length > 0));
  const srt = buildSrt(fixtureProject());
  assert.match(srt, /^1\n00:00:00,000 --> /);
  assert.ok(srt.includes("00:00:08,000") || srt.includes("00:00:07,9"));
  assert.ok(!srt.includes("undefined"));
});

test("OTIO export has video, voice-over and BGM tracks with matching durations", () => {
  const project = fixtureProject();
  const otio = buildOtio(project, { fps: 30, width: 720, height: 1280 }) as any;
  assert.equal(otio.OTIO_SCHEMA, "Timeline.1");
  assert.equal(otio.tracks.OTIO_SCHEMA, "Stack.1");
  const [video, voice, bgm] = otio.tracks.children;
  assert.equal(video.kind, "Video");
  assert.equal(video.children.length, 3);
  assert.equal(video.children[0].media_reference.target_url, "assets/beat_01.mp4");
  assert.equal(video.children.reduce((s: number, c: any) => s + c.source_range.duration.value, 0), 240);
  assert.equal(voice.kind, "Audio");
  assert.ok(voice.children.some((c: any) => c.OTIO_SCHEMA === "Gap.1"));
  assert.ok(voice.children.some((c: any) => c.OTIO_SCHEMA === "Clip.1" && c.media_reference.target_url === "assets/beat_01_voice.wav"));
  assert.equal(bgm.kind, "Audio");
  assert.equal(bgm.children[0].media_reference.target_url, "assets/bgm.mp3");
  const voiceFrames = voice.children.reduce((sum: number, c: any) => sum + c.source_range.duration.value, 0);
  assert.equal(voiceFrames, 240);
});

test("markdown, CSV and file slug helpers", () => {
  const project = fixtureProject();
  const script = buildScriptMarkdown(project);
  assert.ok(script.includes("# 测试标题"));
  assert.ok(script.includes("## 分镜脚本"));
  assert.ok(script.includes("评论区领取试用链接"));
  assert.ok(buildStoryboardMarkdown(project).includes("![镜头 01 背景](assets/beat_01_bg.png)"));
  const csv = buildShotlistCsv(project);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.equal(csv.trim().split(/\r?\n/).length, 4);
  assert.equal(slugify("Hello World! 你好", "fallback"), "hello-world");
  assert.equal(slugify("中文标题", "replica-abc"), "replica-abc");
});
