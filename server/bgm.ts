import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import { ffmpeg } from "./ffmpeg.ts";

/**
 * A tiny, dependency-free "beat bed" generator used when no music model or
 * licensed library is configured. It is intentionally simple (warm pad, sub
 * bass, soft kick, hats) and is labelled as a local synth track everywhere.
 *
 * The generated file is a placeholder BGM slot: replace it in the editable
 * project or disable it with REPLICA_LOCAL_BGM=off.
 */

const SR = 32000;
const BPM = 108;

function midi(n: number): number {
  return 440 * Math.pow(2, (n - 69) / 12);
}

// Cm | Ab | Bb | Eb — two octaves around the speech band.
const CHORDS: number[][] = [
  [48, 51, 55],
  [44, 48, 51],
  [46, 50, 53],
  [51, 55, 58],
];

function writeWav(samples: Float32Array, channels = 2): Buffer {
  const bytesPerSample = 2;
  const dataSize = samples.length * channels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(SR, 24);
  buffer.writeUInt32LE(SR * channels * bytesPerSample, 28);
  buffer.writeUInt16LE(channels * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-0.98, Math.min(0.98, samples[i]));
    const s = Math.round(v * 32767);
    buffer.writeInt16LE(s, offset);
    buffer.writeInt16LE(s, offset + 2);
    offset += 4;
  }
  return buffer;
}

export async function generateBeatBed(opts: {
  outPath: string;
  durationSec: number;
  bpm?: number;
}): Promise<{ durationSec: number; bpm: number; wavPath: string }> {
  const bpm = opts.bpm ?? BPM;
  const beatDur = 60 / bpm;
  const barDur = beatDur * 4;
  const maxLen = 96;
  const target = Math.min(maxLen, Math.max(4, opts.durationSec + 0.1));
  const bars = Math.max(4, Math.ceil(target / barDur));
  const totalSec = bars * barDur;
  const length = Math.ceil(totalSec * SR);
  const out = new Float32Array(length);
  const coversTimeline = totalSec >= opts.durationSec - 0.05;

  // Deterministic white noise table for hats / claps.
  const noise = new Float32Array(8192);
  let seed = 1337;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise[i] = (seed / 4294967296) * 2 - 1;
  }

  const padAmp = 0.036;
  const fadeIn = 0.6;
  const fadeOut = 1.0;
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    const barIdx = Math.floor(t / barDur) % 4;
    const barPos = t - Math.floor(t / barDur) * barDur;
    const chord = CHORDS[barIdx];
    const beatPos = t - Math.floor(t / beatDur) * beatDur;
    const beatIdx = Math.floor(t / beatDur);
    const tSinceBeat = beatPos;

    // ---- pad ----
    let pad = 0;
    const barFade = Math.min(1, barPos / 0.7) * Math.min(1, (barDur - barPos) / 0.45);
    for (let c = 0; c < chord.length; c++) {
      const f = midi(chord[c]);
      pad += Math.sin(2 * Math.PI * f * t + c * 0.6) * 0.62;
      pad += Math.sin(2 * Math.PI * f * 1.006 * t + c * 1.3) * 0.38;
      pad += Math.sin(2 * Math.PI * f * 2 * t + 0.2) * 0.16;
    }
    const sidechain = 0.55 + 0.45 * (1 - Math.exp(-tSinceBeat / 0.085));
    const lfo = 0.86 + 0.14 * Math.sin(2 * Math.PI * 0.11 * t);
    let sample = pad * padAmp * barFade * sidechain * lfo;

    // ---- kick (sine sweep) ----
    if (tSinceBeat < 0.24) {
      const sweep = 46 + 88 * Math.exp(-tSinceBeat / 0.04);
      const phase = 2 * Math.PI * (46 * tSinceBeat + 88 * 0.04 * (1 - Math.exp(-tSinceBeat / 0.04)));
      const amp = Math.min(1, tSinceBeat / 0.004) * Math.exp(-tSinceBeat / 0.085);
      sample += Math.sin(phase) * 0.42 * amp * 0.58;
    }

    // ---- sub bass ----
    const root = midi(chord[0] - 12);
    const bassEnv = Math.min(1, tSinceBeat / 0.012) * Math.exp(-tSinceBeat / 0.5);
    sample += Math.sin(2 * Math.PI * root * t) * 0.105 * bassEnv;
    sample += Math.sin(2 * Math.PI * root * 2 * t + 0.4) * 0.02 * bassEnv;

    // ---- hats on 8th notes ----
    const half = beatDur / 2;
    const hatPos = t - Math.floor(t / half) * half;
    if (hatPos < 0.05) {
      const offbeat = Math.floor(t / half) % 2 === 1;
      const n = noise[(i * 7919) % noise.length];
      sample += n * Math.exp(-hatPos / 0.012) * (offbeat ? 0.052 : 0.024);
    }

    // ---- soft clap on 2 and 4 ----
    const inBarBeat = beatIdx % 4;
    if ((inBarBeat === 1 || inBarBeat === 3) && tSinceBeat < 0.14) {
      const n = noise[(i * 104729) % noise.length];
      sample += n * Math.exp(-tSinceBeat / 0.035) * 0.046;
    }

    // ---- global fades ----
    let gain = 1;
    if (t < fadeIn) gain *= t / fadeIn;
    if (coversTimeline) {
      const remain = totalSec - t;
      if (remain < fadeOut) gain *= Math.max(0, remain / fadeOut);
    }
    out[i] = sample * gain;
  }

  // Normalise peaks to a comfortable level.
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
    sum += out[i] * out[i];
  }
  const rms = Math.sqrt(sum / Math.max(1, length));
  const gain = peak > 0.001 ? Math.min(0.82 / peak, 0.16 / Math.max(rms, 0.0001)) : 1;
  for (let i = 0; i < length; i++) out[i] = out[i] * gain;

  const wavPath = `${opts.outPath}.wav`;
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  await fs.writeFile(wavPath, writeWav(out));
  await ffmpeg(
    ["-y", "-i", wavPath, "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-ac", "2", opts.outPath],
    { timeoutMs: 120_000 },
  );
  await fs.rm(wavPath, { force: true });
  return { durationSec: Math.round(totalSec * 1000) / 1000, bpm, wavPath };
}

export function localBgmConfig() {
  return { enabled: config.localBgm, volume: config.localBgmVolume };
}
