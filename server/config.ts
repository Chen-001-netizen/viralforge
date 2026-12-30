import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";

function env(name: string, fallback = ""): string {
  const raw = process.env[name];
  return (raw === undefined || raw === "" ? fallback : raw).trim();
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function baseUrl(name: string, fallback: string): string {
  return env(name, fallback).replace(/\/+$/, "");
}

/** `off` / `none` / `disabled` lets a capability be turned off explicitly. */
function capabilityModel(raw: string): string {
  return /^(off|none|disabled)$/i.test(raw.trim()) ? "" : raw.trim();
}

const cwd = process.cwd();
const llmBase = baseUrl("REPLICA_LLM_BASE_URL", "https://api.openai.com/v1");
const llmKey = env("REPLICA_LLM_API_KEY");
const llmModel = env("REPLICA_LLM_MODEL", "gpt-4o-mini");

const imageKey = env("REPLICA_IMAGE_API_KEY", llmKey);
const imageModel = capabilityModel(env("REPLICA_IMAGE_MODEL", "gpt-image-1"));
const ttsKey = env("REPLICA_TTS_API_KEY", llmKey);
const ttsModel = capabilityModel(env("REPLICA_TTS_MODEL", "tts-1"));
const asrKey = env("REPLICA_ASR_API_KEY", llmKey);
const asrModel = capabilityModel(env("REPLICA_ASR_MODEL", "whisper-1"));

const localTtsMode = env("REPLICA_LOCAL_TTS", "auto").toLowerCase();

const ffprobeBinary =
  ffprobeStatic && typeof ffprobeStatic.path === "string" && fs.existsSync(ffprobeStatic.path)
    ? ffprobeStatic.path
    : "ffprobe";

export const config = {
  version: "0.2.0",
  port: num("PORT", 8787),
  host: env("HOST", "127.0.0.1"),
  dataDir: path.resolve(cwd, env("REPLICA_DATA_DIR", "data")),
  webDist: path.resolve(cwd, "app/dist"),
  samplesDir: path.resolve(cwd, "samples"),
  repoUrl: env("REPLICA_REPO_URL"),
  ffmpegPath: ffmpegStatic && typeof ffmpegStatic === "string" ? ffmpegStatic : "ffmpeg",
  ffprobePath: ffprobeBinary,
  maxUploadMb: num("REPLICA_MAX_UPLOAD_MB", 200),
  maxBeats: Math.max(2, Math.min(16, Math.round(num("REPLICA_MAX_BEATS", 10)))),
  minShotSec: Math.max(0.4, num("REPLICA_MIN_SHOT_SEC", 0.8)),
  // A relatively sensitive default: subtle-but-real cuts (e.g. similar colour
  // fields) score low. Fragments are merged by minShotSec/maxBeats and the
  // threshold can be raised with REPLICA_SCENE_THRESHOLD for very busy footage.
  sceneThreshold: Math.max(0.03, Math.min(0.9, num("REPLICA_SCENE_THRESHOLD", 0.1))),
  localTtsMode: ["auto", "on", "off"].includes(localTtsMode) ? (localTtsMode as "auto" | "on" | "off") : "auto",
  localTtsRate: Math.max(-10, Math.min(10, Math.round(num("REPLICA_LOCAL_TTS_RATE", 1)))),
  localBgm: env("REPLICA_LOCAL_BGM", "on").toLowerCase() !== "off",
  localBgmVolume: Math.max(0, Math.min(1, num("REPLICA_BGM_VOLUME", 0.22))),
  /** Optional pre-installed yt-dlp executable, for other-platform share links. */
  ytdlpPath: env("REPLICA_YTDLP_PATH"),
  ytdlpAutoDownload: env("REPLICA_YTDLP_AUTO_DOWNLOAD", "on").toLowerCase() !== "off",
  /** Optional override for the official yt-dlp release download URL. */
  ytdlpDownloadUrl: env("REPLICA_YTDLP_DOWNLOAD_URL"),
  /** Preferred max resolution for generic share imports (Douyin gives 720p). */
  shareMaxHeight: Math.max(240, Math.min(4096, Math.round(num("REPLICA_SHARE_MAX_HEIGHT", 1080)))),
  providers: {
    llm: {
      baseUrl: llmBase,
      apiKey: llmKey,
      model: llmModel,
      enabled: Boolean(llmKey && llmModel),
    },
    image: {
      baseUrl: baseUrl("REPLICA_IMAGE_BASE_URL", llmBase),
      apiKey: imageKey,
      model: imageModel,
      size: env("REPLICA_IMAGE_SIZE", "1024x1536"),
      enabled: Boolean(imageKey && imageModel),
    },
    tts: {
      baseUrl: baseUrl("REPLICA_TTS_BASE_URL", llmBase),
      apiKey: ttsKey,
      model: ttsModel,
      voice: env("REPLICA_TTS_VOICE", "alloy"),
      enabled: Boolean(ttsKey && ttsModel),
    },
    asr: {
      baseUrl: baseUrl("REPLICA_ASR_BASE_URL", llmBase),
      apiKey: asrKey,
      model: asrModel,
      enabled: Boolean(asrKey && asrModel),
    },
  },
} as const;

export type AppConfig = typeof config;
