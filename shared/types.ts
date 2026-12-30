/**
 * ViralForge shared data model.
 *
 * Everything the studio edits, renders and exports is described by a single
 * `Project` document. The format is intentionally plain JSON so it can be
 * versioned, diffed and re-opened by other tools.
 */

export const PROJECT_SCHEMA = "viralforge.project/0.1" as const;
export const APP_VERSION = "0.4.0";

export type BeatRole = "hook" | "context" | "problem" | "point" | "proof" | "twist" | "cta";
export type Motion = "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "static";
export type Aspect = "9:16" | "16:9" | "1:1" | "4:5" | "other";
export type RemixMode = "local" | "ai";

/* ------------------------------------------------------------------ */
/* Source video                                                        */
/* ------------------------------------------------------------------ */

export interface SourceMeta {
  kind: "upload" | "url" | "sample";
  name: string;
  originalName?: string;
  /** Path relative to the project directory, e.g. "source/video.mp4". */
  videoPath: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
  rightsAcknowledged: boolean;
  aspect: Aspect;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Analysis / blueprint                                                */
/* ------------------------------------------------------------------ */

export type TranscriptSource = "user" | "asr" | "sample" | "none";

export interface AnalysisState {
  status: "pending" | "running" | "done" | "failed";
  /** 0-100, suitable for a progress bar. */
  progress: number;
  /** Human readable current step (Chinese), e.g. "切分镜头". */
  stage: string;
  error?: string;
  usedLLM?: boolean;
  usedASR?: boolean;
  usedVision?: boolean;
  cutCount?: number;
  avgShotSec?: number;
  pacing?: "slow" | "medium" | "fast";
  styleTags: string[];
  dominantColors: string[];
  summary?: string;
  hookAnalysis?: string;
  originalText?: string;
  transcriptSource?: TranscriptSource;
  /** Optional transcript / script pasted by the user at upload time. */
  referenceText?: string;
  warnings: string[];
}

export interface ReferenceBeat {
  id: string;
  index: number;
  startSec: number;
  endSec: number;
  role: BeatRole;
  roleReason?: string;
  /** Relative path, e.g. "reference/beat_01.jpg". */
  keyframe: string;
  palette: string[];
  description: string;
  /** Transcript / spoken line (may be empty when no ASR was configured). */
  originalText: string;
  /** Text the vision model saw rendered in the frame. */
  onScreenText?: string;
  visualStyle?: string;
  brightness?: number;
  saturation?: number;
  /** Relative audio energy, 0..1. */
  energy?: number;
}

/* ------------------------------------------------------------------ */
/* Remix                                                               */
/* ------------------------------------------------------------------ */

export interface GeneratedAsset {
  kind: "image" | "video" | "audio";
  /** Relative path inside the project, e.g. "remix/beat_01_bg.png". */
  path: string;
  provider: string;
  prompt?: string;
  mime?: string;
  updatedAt: string;
  /** For voice assets: the narration text this audio was generated from. */
  forText?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  note?: string;
}

export interface RemixBeat {
  id: string;
  refBeatId: string;
  index: number;
  startSec: number;
  endSec: number;
  role: BeatRole;
  /** Big on-screen headline. May contain "\n". */
  headline: string;
  subtitle: string;
  narration: string;
  visualPrompt: string;
  description: string;
  motion: Motion;
  accent: string;
  asset?: GeneratedAsset;
  voice?: GeneratedAsset;
}

export interface RemixBrief {
  topic: string;
  audience: string;
  /** One selling point per line. */
  sellingPoints: string;
  tone: string;
  cta: string;
}

export interface RemixState {
  status: "none" | "pending" | "running" | "done" | "failed";
  progress: number;
  stage: string;
  error?: string;
  mode?: RemixMode;
  brief?: RemixBrief;
  title?: string;
  caption?: string;
  beats: RemixBeat[];
  bgm?: GeneratedAsset & { mood?: string; moodLabel?: string; bpm?: number };
  warnings: string[];
  updatedAt?: string;
}

/* ------------------------------------------------------------------ */
/* Render + export                                                     */
/* ------------------------------------------------------------------ */

export interface RenderState {
  status: "none" | "running" | "done" | "failed";
  progress: number;
  stage: string;
  error?: string;
  previewPath?: string;
  previewUpdatedAt?: string;
  /** remix.updatedAt the preview was rendered from. */
  sourceVersion?: string;
}

export interface ExportState {
  status: "none" | "running" | "done" | "failed";
  progress: number;
  stage: string;
  error?: string;
  filename?: string;
  generatedAt?: string;
  formats?: string[];
  sourceVersion?: string;
  sizeBytes?: number;
}

export interface Project {
  schema: typeof PROJECT_SCHEMA;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  source: SourceMeta;
  analysis: AnalysisState;
  reference: { beats: ReferenceBeat[] };
  remix: RemixState;
  render: RenderState;
  exportState: ExportState;
}

export interface ProjectSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  durationSec: number;
  aspect: Aspect;
  analysisStatus: AnalysisState["status"];
  remixStatus: RemixState["status"];
  mode?: RemixMode;
  thumb?: string;
  thumbVersion?: string;
}

/* ------------------------------------------------------------------ */
/* API payloads                                                        */
/* ------------------------------------------------------------------ */

export interface ProviderInfo {
  enabled: boolean;
  model: string;
  baseUrl: string;
  /** Present for the text/vision provider (inferred or saved via the model settings UI). */
  providerId?: string;
  label?: string;
  vision?: boolean;
}

export interface HealthInfo {
  ok: boolean;
  version: string;
  ffmpeg: boolean;
  providers: {
    llm: ProviderInfo;
    image: ProviderInfo & { size: string };
    tts: ProviderInfo & { voice: string };
    asr: ProviderInfo;
    localTts: { available: boolean; voice?: string; culture?: string };
  };
  limits: { maxUploadMb: number; maxBeats: number };
  sampleAvailable: boolean;
  repoUrl: string | null;
}

export interface JobInfo {
  id: string;
  projectId: string;
  type: "regenerate" | "preview";
  status: "running" | "done" | "failed";
  progress: number;
  stage: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
}

/** Front-end view of the single-beat job currently shown in the editor. */
export interface BeatJobState {
  beatId: string;
  kind: "beat" | "preview";
  stage: string;
  progress: number;
}

export type RemixRequestMode = "auto" | "local" | "ai";

export interface RemixRequest {
  brief: RemixBrief;
  mode: RemixRequestMode;
}

/** Client → server PATCH payload for one beat. */
export interface BeatPatch {
  id: string;
  durationSec?: number;
  role?: BeatRole;
  headline?: string;
  subtitle?: string;
  narration?: string;
  visualPrompt?: string;
  description?: string;
  motion?: Motion;
  accent?: string;
}

export interface ProjectPatch {
  title?: string;
  order?: string[];
  beats?: BeatPatch[];
}

export interface RegenerateRequest {
  rewriteCopy?: boolean;
  instruction?: string;
}

export interface CreateProjectResponse {
  projectId: string;
  project: Project;
}
