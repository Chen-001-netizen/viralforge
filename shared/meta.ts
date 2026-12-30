import type {
  Aspect,
  BeatRole,
  HealthInfo,
  Motion,
  Project,
  RemixBrief,
  RemixBeat,
} from "./types.ts";

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

export interface RoleMeta {
  label: string;
  en: string;
  color: string;
  hint: string;
}

export const ROLE_META: Record<BeatRole, RoleMeta> = {
  hook: {
    label: "钩子",
    en: "HOOK",
    color: "#ff5c35",
    hint: "前几秒抓停：抛出冲突、结果或强问题",
  },
  context: {
    label: "背景",
    en: "CONTEXT",
    color: "#8b7cff",
    hint: "交代场景与前提，让观众快速进入语境",
  },
  problem: {
    label: "痛点",
    en: "PROBLEM",
    color: "#ff4d7d",
    hint: "放大用户的困扰或常见误区",
  },
  point: {
    label: "干货",
    en: "POINT",
    color: "#d8ff4f",
    hint: "一次只讲一个要点，信息密度高",
  },
  proof: {
    label: "证明",
    en: "PROOF",
    color: "#4dd6c1",
    hint: "用结果、案例或前后对比建立信任",
  },
  twist: {
    label: "反转",
    en: "TWIST",
    color: "#ffb347",
    hint: "打破预期，把注意力重新拉回来",
  },
  cta: {
    label: "行动",
    en: "CTA",
    color: "#f4f1ea",
    hint: "给出明确、单一的下一步动作",
  },
};

export const ROLE_ORDER: BeatRole[] = ["hook", "context", "problem", "point", "proof", "twist", "cta"];

export const MOTION_LABELS: Record<Motion, string> = {
  "zoom-in": "缓推",
  "zoom-out": "缓拉",
  "pan-left": "左摇",
  "pan-right": "右摇",
  static: "静止",
};

export const TONE_PRESETS = ["干脆、有冲击力", "专业可信", "轻松幽默", "温暖治愈", "高能种草"];

export const TRANSCRIPT_SOURCE_LABELS: Record<string, string> = {
  user: "你粘贴的参考文案",
  asr: "语音识别",
  sample: "示例脚本",
  none: "未识别",
};

export const LOCAL_TTS_LABEL = "系统语音（本地）";
export const DEMO_VISUAL_PROVIDER = "local-demo";
export const LOCAL_BGM_PROVIDER = "local-synth";

/* ------------------------------------------------------------------ */
/* Progress steps                                                      */
/* ------------------------------------------------------------------ */

export interface StepDef {
  label: string;
  detail: string;
  at: number;
}

export const ANALYSIS_STEPS: StepDef[] = [
  { label: "读取视频", detail: "解析时长、分辨率与帧率", at: 0 },
  { label: "切分镜头", detail: "检测画面切换点，得到节奏骨架", at: 8 },
  { label: "提取关键帧与主色", detail: "每个镜头选一帧代表画面", at: 32 },
  { label: "分析节奏与音频能量", detail: "计算镜长、语速与响度起伏", at: 60 },
  { label: "识别口播文案", detail: "语音识别，或读取你粘贴的文案", at: 68 },
  { label: "理解画面与结构", detail: "视觉模型解析画面含义（可选）", at: 79 },
  { label: "生成复刻蓝图", detail: "整理镜头角色、风格标签与建议", at: 93 },
];

export const REMIX_STEPS: StepDef[] = [
  { label: "生成原创文案", detail: "按原片的节奏骨架逐镜重写", at: 0 },
  { label: "生成画面素材", detail: "AI 生图或本地演示画面", at: 18 },
  { label: "生成配音", detail: "模型 TTS 或系统语音，自动适配时长", at: 72 },
  { label: "铺设节拍底乐", detail: "可替换的 BGM 音轨（本地合成）", at: 90 },
  { label: "校验时间线", detail: "整理为可编辑的工程结构", at: 97 },
];

export const RENDER_STEPS: StepDef[] = [
  { label: "合成预览帧", detail: "把背景、标题与字幕合成为画面", at: 0 },
  { label: "混合音轨", detail: "口播按镜头起点对齐 + BGM", at: 55 },
  { label: "编码 MP4", detail: "H.264 / AAC，可直接预览和分享", at: 70 },
];

export const EXPORT_STEPS: StepDef[] = [
  { label: "准备预览与分镜素材", detail: "确保成片与分镜片段是最新的", at: 0 },
  { label: "生成可编辑工程", detail: "Remotion、OTIO、字幕与文档", at: 45 },
  { label: "打包工程包", detail: "压缩为可下载的 .zip", at: 88 },
];

export function stepIndex(steps: StepDef[], progress: number, done = false): number {
  if (done) return steps.length;
  let idx = 0;
  for (let i = 0; i < steps.length; i++) {
    if (progress >= steps[i].at) idx = i;
  }
  return idx;
}

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 00:04.2 style timecode. */
export function formatTime(sec: number, tenths = true): string {
  const safe = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const totalTenths = Math.round(safe * 10);
  const m = Math.floor(totalTenths / 600);
  const s = Math.floor((totalTenths % 600) / 10);
  const t = totalTenths % 10;
  return tenths ? `${pad2(m)}:${pad2(s)}.${t}` : `${pad2(m)}:${pad2(s)}`;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec)) return "0.0s";
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = (sec - m * 60).toFixed(1);
    return `${m}m ${s}s`;
  }
  return `${sec.toFixed(1)}s`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function timelineEnd(beats: Array<{ endSec: number }>): number {
  if (!beats.length) return 0;
  return beats[beats.length - 1].endSec;
}

export function aspectValue(aspect: Aspect, width = 9, height = 16): number {
  switch (aspect) {
    case "9:16":
      return 9 / 16;
    case "16:9":
      return 16 / 9;
    case "1:1":
      return 1;
    case "4:5":
      return 0.8;
    default:
      return width > 0 && height > 0 ? width / height : 9 / 16;
  }
}

export function aspectLabel(aspect: Aspect): string {
  if (aspect === "other") return "自定义比例";
  return aspect;
}

export function aspectFromDims(w: number, h: number): Aspect {
  if (!w || !h) return "other";
  const r = w / h;
  const close = (t: number) => Math.abs(r - t) / t < 0.035;
  if (close(9 / 16)) return "9:16";
  if (close(16 / 9)) return "16:9";
  if (close(1)) return "1:1";
  if (close(0.8)) return "4:5";
  return "other";
}

export function isVertical(aspect: Aspect, w = 9, h = 16): boolean {
  return aspectValue(aspect, w, h) < 1;
}

export function pacingLabel(pacing?: "slow" | "medium" | "fast"): string {
  if (pacing === "fast") return "快节奏";
  if (pacing === "slow") return "慢节奏";
  if (pacing === "medium") return "中速节奏";
  return "—";
}

/** Find the beat playing at `t`; the last beat is inclusive of its end. */
export function beatAt<T extends { startSec: number; endSec: number }>(beats: T[], t: number): T | undefined {
  if (!beats.length) return undefined;
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const last = i === beats.length - 1;
    if (t >= b.startSec && (t < b.endSec || (last && t <= b.endSec + 0.001))) return b;
  }
  return t < beats[0].startSec ? beats[0] : beats[beats.length - 1];
}

/** Re-flow start/end so beats are contiguous, starting at 0. */
export function reflowBeats<T extends { startSec: number; endSec: number }>(beats: T[]): T[] {
  let cursor = 0;
  for (const b of beats) {
    const dur = Math.max(0.3, (b.endSec || 0) - (b.startSec || 0) || 0.3);
    b.startSec = round3(cursor);
    cursor += dur;
    b.endSec = round3(cursor);
  }
  return beats;
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/* ------------------------------------------------------------------ */
/* Brief suggestions                                                   */
/* ------------------------------------------------------------------ */

export function suggestedBrief(project: Project): RemixBrief {
  if (project.remix.brief) return { ...project.remix.brief };
  if (project.source.kind === "sample") {
    return {
      topic: "AI 爆款视频复刻工具",
      audience: "想做短视频的内容创作者",
      sellingPoints: "一键拆解爆款节奏\n把结构改写成原创脚本\n导出可继续编辑的 Remotion 工程",
      tone: TONE_PRESETS[0],
      cta: "开源项目，点个 Star 支持一下",
    };
  }
  const fallbackTopic = project.title.replace(/\.[a-z0-9]{2,5}$/i, "").trim() || "我的新作品";
  return {
    topic: fallbackTopic,
    audience: "",
    sellingPoints: "",
    tone: TONE_PRESETS[0],
    cta: "关注我，了解更多",
  };
}

export function hasLLM(health: HealthInfo | null): boolean {
  return Boolean(health?.providers.llm.enabled);
}

export function remixBeatSummary(beat: RemixBeat): string {
  return beat.headline.replace(/\n/g, " ").slice(0, 22);
}

export function isPreviewFresh(project: Project): boolean {
  return (
    project.render.status === "done" &&
    Boolean(project.render.previewPath) &&
    project.render.sourceVersion === project.remix.updatedAt
  );
}

export function isExportFresh(project: Project): boolean {
  return (
    project.exportState.status === "done" &&
    project.exportState.sourceVersion === project.remix.updatedAt
  );
}
