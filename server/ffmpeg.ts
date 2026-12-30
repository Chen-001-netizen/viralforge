import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";

export function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

interface RunOptions {
  cwd?: string;
  timeoutMs?: number;
}

function spawnCollect(
  bin: string,
  args: string[],
  opts: RunOptions,
): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, windowsHide: true });
    const out: Buffer[] = [];
    let stderr = "";
    let settled = false;
    const timeout = opts.timeoutMs ?? 15 * 60 * 1000;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`${path.basename(bin)} 执行超时（${Math.round(timeout / 1000)}s）`));
    }, timeout);
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout: Buffer.concat(out), stderr, code: code ?? -1 });
    });
  });
}

function tail(text: string, n = 1400): string {
  return text.length > n ? text.slice(-n) : text;
}

export async function run(bin: string, args: string[], opts: RunOptions = {}): Promise<{ stdout: string; stderr: string }> {
  const res = await spawnCollect(bin, args, opts);
  if (res.code !== 0) {
    throw new Error(`${path.basename(bin)} 执行失败（退出码 ${res.code}）：${tail(res.stderr) || "无错误输出"}`);
  }
  return { stdout: res.stdout.toString(), stderr: res.stderr };
}

export async function runBinary(bin: string, args: string[], opts: RunOptions = {}): Promise<Buffer> {
  const res = await spawnCollect(bin, args, opts);
  if (res.code !== 0) {
    throw new Error(`${path.basename(bin)} 执行失败（退出码 ${res.code}）：${tail(res.stderr) || "无错误输出"}`);
  }
  return res.stdout;
}

export async function ffmpeg(args: string[], opts: RunOptions = {}): Promise<{ stdout: string; stderr: string }> {
  return run(config.ffmpegPath, ["-hide_banner", "-nostdin", ...args], opts);
}

/* ------------------------------------------------------------------ */
/* Probing                                                             */
/* ------------------------------------------------------------------ */

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  tags?: Record<string, string>;
  side_data_list?: Array<{ rotation?: number; side_data_type?: string }>;
  disposition?: Record<string, number>;
}

interface ProbeResult {
  streams?: ProbeStream[];
  format?: { duration?: string; size?: string };
}

export async function ffprobeJson(file: string): Promise<ProbeResult> {
  const { stdout } = await run(
    config.ffprobePath,
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
    { timeoutMs: 60_000 },
  );
  return JSON.parse(stdout) as ProbeResult;
}

export function parseRational(value?: string): number {
  if (!value) return 0;
  const [a, b] = value.split("/").map((s) => Number(s));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
  return a / b;
}

export interface ProbedVideo {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
}

export async function probeVideo(file: string): Promise<ProbedVideo> {
  const info = await ffprobeJson(file);
  const streams = info.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video" && (s.disposition?.attached_pic ?? 0) !== 1);
  if (!video) throw new Error("没有找到视频流，请确认文件是可播放的视频。");
  let width = Number(video.width) || 0;
  let height = Number(video.height) || 0;
  if (!width || !height) throw new Error("无法读取视频分辨率。");

  const rotationRaw =
    video.side_data_list?.find((s) => typeof s.rotation === "number")?.rotation ??
    Number(video.tags?.rotate ?? 0);
  const rotation = Number.isFinite(Number(rotationRaw)) ? Number(rotationRaw) : 0;
  if (Math.abs(Math.round(rotation)) % 180 === 90) {
    [width, height] = [height, width];
  }

  const durationRaw = info.format?.duration ?? video.duration;
  const durationSec = Number(durationRaw);
  if (!Number.isFinite(durationSec) || durationSec <= 0.05) throw new Error("无法读取视频时长，视频可能已损坏。");

  let fps = parseRational(video.avg_frame_rate) || parseRational(video.r_frame_rate) || 30;
  if (!Number.isFinite(fps) || fps < 1 || fps > 240) fps = 30;

  const stat = await fs.stat(file);
  return {
    durationSec: round3(durationSec),
    width,
    height,
    fps: Math.round(fps * 100) / 100,
    hasAudio: streams.some((s) => s.codec_type === "audio"),
    sizeBytes: stat.size,
  };
}

export async function probeDuration(file: string): Promise<number> {
  try {
    const info = await ffprobeJson(file);
    const raw = info.format?.duration ?? info.streams?.find((s) => s.codec_type === "audio")?.duration;
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

/* ------------------------------------------------------------------ */
/* Analysis primitives                                                 */
/* ------------------------------------------------------------------ */

export async function detectSceneCuts(videoPath: string, threshold: number, durationSec: number): Promise<number[]> {
  const filter = `select='gt(scene,${threshold})',showinfo`;
  const { stderr } = await ffmpeg(
    ["-nostats", "-i", videoPath, "-an", "-vf", filter, "-f", "null", "-"],
    { timeoutMs: 5 * 60 * 1000 },
  );
  const cuts: number[] = [];
  const re = /pts_time:\s*([0-9]+(?:\.[0-9]+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stderr))) {
    const t = Number(m[1]);
    if (!Number.isFinite(t)) continue;
    if (t < 0.3 || t > durationSec - 0.3) continue;
    if (cuts.length && Math.abs(cuts[cuts.length - 1] - t) < 0.2) continue;
    cuts.push(t);
  }
  return cuts;
}

export async function extractKeyframe(videoPath: string, timeSec: number, outPath: string): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await ffmpeg(
    [
      "-y",
      "-ss",
      Math.max(0, timeSec).toFixed(3),
      "-i",
      videoPath,
      "-frames:v",
      "1",
      "-vf",
      "scale=720:-2:flags=lanczos",
      "-q:v",
      "2",
      outPath,
    ],
    { timeoutMs: 120_000 },
  );
  const stat = await fs.stat(outPath).catch(() => undefined);
  if (!stat || stat.size < 500) throw new Error(`关键帧提取失败（${timeSec.toFixed(2)}s）`);
}

export async function extractAudioWav(videoPath: string, outPath: string): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await ffmpeg(
    ["-y", "-i", videoPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outPath],
    { timeoutMs: 5 * 60 * 1000 },
  );
}

/**
 * Decode a mono 8k PCM stream and compute one relative energy value per beat.
 * This is deliberately dependency-free (no numpy / librosa).
 */
export async function computeBeatEnergy(
  videoPath: string,
  beats: Array<{ startSec: number; endSec: number }>,
  sampleRate = 8000,
): Promise<number[]> {
  let pcm: Buffer;
  try {
    pcm = await runBinary(
      config.ffmpegPath,
      ["-hide_banner", "-nostdin", "-v", "error", "-i", videoPath, "-vn", "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "-"],
      { timeoutMs: 3 * 60 * 1000 },
    );
  } catch {
    return beats.map(() => 0.35);
  }
  if (pcm.length < 2) return beats.map(() => 0.35);
  const aligned = new ArrayBuffer(pcm.byteLength - (pcm.byteLength % 2));
  new Uint8Array(aligned).set(pcm.subarray(0, aligned.byteLength));
  const samples = new Int16Array(aligned);
  const raws: number[] = [];
  for (const beat of beats) {
    const from = Math.max(0, Math.floor(beat.startSec * sampleRate));
    const to = Math.min(samples.length, Math.max(from + 1, Math.floor(beat.endSec * sampleRate)));
    let sum = 0;
    let count = 0;
    for (let i = from; i < to; i++) {
      const v = samples[i] / 32768;
      sum += v * v;
      count++;
    }
    raws.push(count ? sum / count : 0);
  }
  const max = Math.max(...raws, 0);
  if (!(max > 1e-8)) return beats.map(() => 0.3);
  return raws.map((r) => Math.round((0.25 + 0.75 * Math.sqrt(Math.max(0, r) / max)) * 100) / 100);
}

/* ------------------------------------------------------------------ */
/* Composition                                                         */
/* ------------------------------------------------------------------ */

export interface ComposeFrame {
  /** File name relative to `cwd` (the directory holding frames.txt). */
  file: string;
  durationSec: number;
}

export interface ComposeAudio {
  file: string;
  startSec: number;
  volume?: number;
  maxDurationSec?: number;
  loop?: boolean;
}

export interface ComposeOptions {
  cwd: string;
  frames: ComposeFrame[];
  outPath: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  audios: ComposeAudio[];
  crf?: number;
  preset?: string;
}

function concatQuote(file: string): string {
  return `'${file.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
}

/**
 * Compose a slideshow of still frames (already containing typography) with
 * voice-over clips placed at absolute offsets and an optional looping BGM.
 */
export async function composeFramesVideo(opts: ComposeOptions): Promise<void> {
  const { cwd, frames, outPath, durationSec, width, height, fps, audios } = opts;
  if (!frames.length) throw new Error("没有可合成的画面帧");
  await fs.mkdir(cwd, { recursive: true });
  const lines: string[] = [];
  for (const f of frames) {
    lines.push(`file ${concatQuote(f.file)}`);
    lines.push(`duration ${Math.max(0.05, f.durationSec).toFixed(3)}`);
  }
  lines.push(`file ${concatQuote(frames[frames.length - 1].file)}`);
  const listPath = path.join(cwd, "frames.txt");
  await fs.writeFile(listPath, lines.join("\n") + "\n", "utf8");

  const args: string[] = ["-y", "-f", "concat", "-safe", "0", "-i", listPath];
  audios.forEach((a) => {
    if (a.loop) args.push("-stream_loop", "-1");
    args.push("-i", a.file);
  });

  const parts: string[] = [
    `[0:v]fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p[v]`,
  ];
  const labels: string[] = [];
  audios.forEach((a, i) => {
    const idx = i + 1;
    const delayMs = Math.max(0, Math.round(a.startSec * 1000));
    const limit = a.maxDurationSec ?? durationSec;
    const chain: string[] = [
      `[${idx}:a]aresample=44100`,
      `atrim=0:${Math.max(0.05, limit).toFixed(3)}`,
      "asetpts=PTS-STARTPTS",
    ];
    if (delayMs > 0) chain.push(`adelay=${delayMs}:all=1`);
    if (a.volume !== undefined && a.volume !== 1) chain.push(`volume=${a.volume.toFixed(3)}`);
    const label = `a${i + 1}`;
    parts.push(`${chain.join(",")}[${label}]`);
    labels.push(`[${label}]`);
  });

  if (labels.length === 0) {
    args.push("-filter_complex", parts.join(";"), "-map", "[v]", "-an");
  } else if (labels.length === 1) {
    parts.push(`${labels[0]}alimiter=limit=0.95[aout]`);
    args.push("-filter_complex", parts.join(";"), "-map", "[v]", "-map", "[aout]");
  } else {
    parts.push(
      `${labels.join("")}amix=inputs=${labels.length}:normalize=0:dropout_transition=0:duration=longest,alimiter=limit=0.95[aout]`,
    );
    args.push("-filter_complex", parts.join(";"), "-map", "[v]", "-map", "[aout]");
  }

  args.push(
    "-t",
    durationSec.toFixed(3),
    "-r",
    String(fps),
    "-c:v",
    "libx264",
    "-preset",
    opts.preset ?? "veryfast",
    "-crf",
    String(opts.crf ?? 22),
    "-pix_fmt",
    "yuv420p",
  );
  if (labels.length > 0) args.push("-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2");
  args.push("-movflags", "+faststart", outPath);

  await ffmpeg(args, { cwd, timeoutMs: 10 * 60 * 1000 });
  const stat = await fs.stat(outPath).catch(() => undefined);
  if (!stat || stat.size < 1000) throw new Error("预览视频编码失败");
}

export async function renderLoopClip(opts: {
  backgroundPath: string;
  outPath: string;
  width: number;
  height: number;
  durationSec: number;
  fps?: number;
}): Promise<void> {
  const fps = opts.fps ?? 30;
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  await ffmpeg(
    [
      "-y",
      "-loop",
      "1",
      "-framerate",
      String(fps),
      "-t",
      opts.durationSec.toFixed(3),
      "-i",
      opts.backgroundPath,
      "-vf",
      `scale=${opts.width}:${opts.height}:force_original_aspect_ratio=increase,crop=${opts.width}:${opts.height},fps=${fps},format=yuv420p`,
      "-an",
      "-t",
      opts.durationSec.toFixed(3),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-movflags",
      "+faststart",
      opts.outPath,
    ],
    { timeoutMs: 3 * 60 * 1000 },
  );
  const stat = await fs.stat(opts.outPath).catch(() => undefined);
  if (!stat || stat.size < 500) throw new Error("分镜片段渲染失败");
}

/**
 * Speed a voice track up (max 1.5x) so it fits the beat without changing the
 * rhythm skeleton. Returns the resulting duration.
 */
export async function fitAudioToDuration(
  filePath: string,
  targetSec: number,
): Promise<{ durationSec: number; changed: boolean }> {
  const original = await probeDuration(filePath);
  if (!original) return { durationSec: 0, changed: false };
  if (original <= targetSec + 0.02) return { durationSec: round3(original), changed: false };
  const factor = Math.min(1.5, original / Math.max(0.3, targetSec - 0.04));
  if (factor <= 1.02) return { durationSec: round3(original), changed: false };
  const ext = path.extname(filePath).toLowerCase();
  const tmp = `${filePath}.fit${ext}`;
  const codecArgs =
    ext === ".mp3"
      ? ["-c:a", "libmp3lame", "-b:a", "128k"]
      : ext === ".wav"
        ? ["-c:a", "pcm_s16le"]
        : ["-c:a", "aac", "-b:a", "128k"];
  await ffmpeg(["-y", "-i", filePath, "-filter:a", `atempo=${factor.toFixed(3)}`, ...codecArgs, tmp], {
    timeoutMs: 120_000,
  });
  const fitted = await probeDuration(tmp);
  if (!fitted || fitted <= 0.05) {
    await fs.rm(tmp, { force: true });
    return { durationSec: round3(original), changed: false };
  }
  await fs.rm(filePath, { force: true });
  await fs.rename(tmp, filePath);
  return { durationSec: round3(fitted), changed: true };
}
