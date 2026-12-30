/**
 * Generate the bundled demo reference video.
 *
 * Everything is original: abstract motion-graphics backgrounds drawn with
 * Canvas, our own Chinese copy, and (on Windows) system TTS for the voice-over.
 * No third-party footage or music is used.
 */
import fs from "node:fs/promises";
import path from "node:path";
import {
  generateDemoCard,
  renderPreviewFrame,
} from "../server/media.ts";
import { composeFramesVideo, ffmpeg, probeDuration, probeVideo } from "../server/ffmpeg.ts";
import { generateBeatBed } from "../server/bgm.ts";
import { detectLocalTts, synthesizeLocal } from "../server/ttsLocal.ts";
import { config } from "../server/config.ts";
import type { BeatRole, Motion } from "../shared/types.ts";

interface SampleBeat {
  role: BeatRole;
  headline: string;
  subtitle: string;
  narration: string;
  palette: string[];
  accent: string;
  motion: Motion;
}

const SAMPLE_BEATS: SampleBeat[] = [
  {
    role: "hook",
    headline: "播放量上不去？",
    subtitle: "先检查这 3 秒",
    narration: "播放量上不去？",
    palette: ["#ff3b30", "#ffb199", "#1a0b0a"],
    accent: "#ff5c35",
    motion: "zoom-in",
  },
  {
    role: "problem",
    headline: "不是内容不好\n是前 3 秒没抓住人",
    subtitle: "用户划走，只需要 0.5 秒",
    narration: "不是内容不好，是前3秒没抓住人。",
    palette: ["#1f1b2e", "#8b7cff", "#f4f1ea"],
    accent: "#ff4d7d",
    motion: "zoom-in",
  },
  {
    role: "point",
    headline: "先抛结果\n再讲过程",
    subtitle: "关键 1 / 3",
    narration: "第一，先抛结果，再讲过程。",
    palette: ["#ffe600", "#111111", "#ff5c35"],
    accent: "#d8ff4f",
    motion: "pan-right",
  },
  {
    role: "point",
    headline: "每 2 秒\n换一个画面",
    subtitle: "关键 2 / 3",
    narration: "第二，每两秒，换一个画面。",
    palette: ["#0a2a43", "#4dd6c1", "#f4f1ea"],
    accent: "#4dd6c1",
    motion: "pan-left",
  },
  {
    role: "twist",
    headline: "真正拉开差距的\n是结尾这一钩",
    subtitle: "多数人忽略了",
    narration: "但真正拉开差距的，是结尾这一钩。",
    palette: ["#46227a", "#ff8ad8", "#f4f1ea"],
    accent: "#8b7cff",
    motion: "zoom-in",
  },
  {
    role: "proof",
    headline: "节奏对了\n完播率直接翻倍",
    subtitle: "同样的内容，更好的结构",
    narration: "节奏对了，完播率直接翻倍。",
    palette: ["#0c3b2e", "#7cff6b", "#f4f1ea"],
    accent: "#4dd6c1",
    motion: "zoom-out",
  },
  {
    role: "cta",
    headline: "关注我\n拆解更多爆款",
    subtitle: "下一条，拆解你的对标账号",
    narration: "关注我，带你拆解更多爆款。",
    palette: ["#f4f1ea", "#ff5c35", "#0b0b0f"],
    accent: "#f4f1ea",
    motion: "zoom-in",
  },
];

const root = process.cwd();
const samplesDir = path.join(root, "samples");
const tmpDir = path.join(samplesDir, "tmp");
const publicDir = path.join(root, "app", "public");
const W = 720;
const H = 1280;
const FPS = 30;

async function main(): Promise<void> {
  await fs.mkdir(samplesDir, { recursive: true });
  await fs.mkdir(publicDir, { recursive: true });
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.mkdir(tmpDir, { recursive: true });

  const local = await detectLocalTts();
  console.log(`[sample] local TTS: ${local.available ? `${local.voice} (${local.culture})` : "unavailable — video will be silent"}`);

  const frames: Array<{ file: string; durationSec: number }> = [];
  const audios: Array<{ file: string; startSec: number; volume?: number; maxDurationSec?: number; loop?: boolean }> = [];
  const transcriptLines: string[] = [];
  const meta: any[] = [];
  let cursor = 0;

  for (let i = 0; i < SAMPLE_BEATS.length; i++) {
    const beat = SAMPLE_BEATS[i];
    const pad = String(i + 1).padStart(2, "0");
    const voicePath = path.join(tmpDir, `voice_${pad}.wav`);
    let voiceDur = 0;
    if (local.available) {
      const res = await synthesizeLocal(beat.narration, voicePath);
      if (res.ok) {
        voiceDur = await probeDuration(voicePath);
        audios.push({ file: voicePath, startSec: cursor, volume: 1, maxDurationSec: 4.5 });
      } else {
        console.warn(`[sample] TTS failed for beat ${i + 1}: ${res.error}`);
      }
    }
    const estimate = Math.max(1.8, Array.from(beat.narration).length / 4.4 + 0.6);
    const duration = Math.round(Math.max(1.8, (voiceDur > 0 ? Math.min(5.2, voiceDur + 0.42) : estimate)) * 10) / 10;

    const cardPath = path.join(tmpDir, `card_${pad}.png`);
    await generateDemoCard({
      outPath: cardPath,
      width: 1080,
      height: 1920,
      index: i,
      total: SAMPLE_BEATS.length,
      role: beat.role,
      palette: beat.palette,
      variant: 71 + i * 13,
    });
    const frameName = `frame_${pad}.png`;
    await renderPreviewFrame({
      backgroundPath: cardPath,
      outPath: path.join(tmpDir, frameName),
      width: W,
      height: H,
      index: i,
      total: SAMPLE_BEATS.length,
      role: beat.role,
      headline: beat.headline,
      subtitle: beat.subtitle,
      accent: beat.accent,
    });
    frames.push({ file: frameName, durationSec: duration });
    transcriptLines.push(beat.narration);
    meta.push({
      index: i,
      role: beat.role,
      startSec: Math.round(cursor * 1000) / 1000,
      endSec: Math.round((cursor + duration) * 1000) / 1000,
      durationSec: duration,
      headline: beat.headline,
      subtitle: beat.subtitle,
      narration: beat.narration,
      voiceDurationSec: Math.round(voiceDur * 1000) / 1000,
    });
    cursor += duration;
    console.log(`[sample] beat ${pad} ${beat.role.padEnd(8)} ${duration.toFixed(1)}s  ${beat.headline.replace(/\n/g, " / ")}`);
  }

  const total = Math.round(cursor * 1000) / 1000;
  if (config.localBgm) {
    const bgmPath = path.join(tmpDir, "bgm.mp3");
    await generateBeatBed({ outPath: bgmPath, durationSec: total });
    audios.push({ file: bgmPath, startSec: 0, volume: config.localBgmVolume, maxDurationSec: total, loop: true });
  }

  const outPath = path.join(samplesDir, "sample-viral.mp4");
  await composeFramesVideo({
    cwd: tmpDir,
    frames,
    outPath,
    durationSec: total,
    width: W,
    height: H,
    fps: FPS,
    audios,
    crf: 25,
  });
  const probed = await probeVideo(outPath);
  await fs.writeFile(path.join(samplesDir, "sample-transcript.txt"), transcriptLines.join("\n") + "\n", "utf8");
  await fs.writeFile(
    path.join(samplesDir, "sample-meta.json"),
    JSON.stringify({ title: "3 个动作，让播放量翻倍", durationSec: total, width: W, height: H, fps: FPS, beats: meta }, null, 2),
    "utf8",
  );
  // Cover for the landing page
  await ffmpeg(["-y", "-i", path.join(tmpDir, "frame_01.png"), "-q:v", "3", path.join(publicDir, "sample-cover.jpg")]);

  await fs.rm(tmpDir, { recursive: true, force: true });
  console.log(`[sample] wrote ${path.relative(root, outPath)} · ${probed.durationSec.toFixed(2)}s · ${probed.width}x${probed.height} · ${(probed.sizeBytes / 1024 / 1024).toFixed(2)} MB`);
}

await main();
