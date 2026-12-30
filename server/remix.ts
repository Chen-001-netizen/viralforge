import path from "node:path";
import { config } from "./config.ts";
import { projectDir, saveProject, HttpError } from "./store.ts";
import {
  DEMO_VISUAL_PROVIDER,
  LOCAL_BGM_PROVIDER,
  LOCAL_TTS_LABEL,
  MOTION_LABELS,
  ROLE_META,
  aspectLabel,
  pad2,
} from "../shared/meta.ts";
import type {
  BeatRole,
  GeneratedAsset,
  Motion,
  Project,
  ReferenceBeat,
  RemixBeat,
  RemixBrief,
  RemixMode,
  RemixRequestMode,
} from "../shared/types.ts";
import { cardDimensions } from "./dimensions.ts";
import { generateBeatBed } from "./bgm.ts";
import { fitAudioToDuration, probeDuration, round3 } from "./ffmpeg.ts";
import { generateDemoCard } from "./media.ts";
import { sanitizeForSpeech, detectLocalTts, synthesizeLocal, type LocalTtsInfo } from "./ttsLocal.ts";
import { chatJSON, generateImage, synthesizeRemote } from "./providers.ts";
import { charLength, cutChars, errorMessage, mapLimit, shortError, uniq } from "./utils.ts";

/* ------------------------------------------------------------------ */
/* Shared types                                                        */
/* ------------------------------------------------------------------ */

export interface ScriptBeat {
  index: number;
  headline: string;
  subtitle: string;
  narration: string;
  visualPrompt: string;
  description: string;
  motion: Motion;
}

export interface ScriptResult {
  title: string;
  caption: string;
  beats: ScriptBeat[];
}

type ProgressFn = (stage: string, progress: number) => void;

const DEFAULT_POINTS = ["先把结论讲清楚", "一次只讲一个重点", "给一个能马上用的方法"];
const SUBTITLE_POINTS = ["先把这一点做到位", "很多人卡在这一步", "先记住，再用起来", "细节就在这里"];

function nowIso(): string {
  return new Date().toISOString();
}

/* ------------------------------------------------------------------ */
/* Brief + copywriting                                                 */
/* ------------------------------------------------------------------ */

export function normalizeBrief(input: Partial<RemixBrief> | undefined): RemixBrief {
  const brief: RemixBrief = {
    topic: String(input?.topic ?? "").trim().slice(0, 80),
    audience: String(input?.audience ?? "").trim().slice(0, 80),
    sellingPoints: String(input?.sellingPoints ?? "").trim().slice(0, 600),
    tone: String(input?.tone ?? "").trim().slice(0, 40) || "干脆、有冲击力",
    cta: String(input?.cta ?? "").trim().slice(0, 80) || "关注我，了解更多",
  };
  if (!brief.topic) throw new HttpError(400, "请填写要焕新的主题或产品名称");
  return brief;
}

export function splitSellingPoints(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/\n+|[；;]+/)
    .map((s) =>
      s
        .replace(/^[\s\-*•·]+/, "")
        .replace(/^\d+[.、)）]\s*/, "")
        .trim(),
    )
    .filter(Boolean)
    .slice(0, 10);
}

function cnNumber(n: number): string {
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
  if (n <= 10) return digits[n] ?? String(n);
  if (n < 20) return `十${digits[n - 10] ?? ""}`;
  return String(n);
}

function joinLines(text: string): string {
  return text.replace(/\s*\n+\s*/g, " ").replace(/\s+/g, " ").trim();
}

/** Choose the longest narration variant that reasonably fits the beat. */
export function fitNarration(candidates: string[], durationSec: number): string {
  const allowed = Math.max(7, durationSec * 4.7 + 1.4);
  const sorted = [...candidates].sort((a, b) => charLength(a) - charLength(b));
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (charLength(sorted[i]) <= allowed) return sorted[i];
  }
  return sorted[0] ?? "";
}

function topicTag(topic: string): string {
  return topic
    .replace(/[^\p{L}\p{N}_]/gu, "")
    .slice(0, 16);
}

function roleVisual(role: BeatRole, point: string): string {
  switch (role) {
    case "hook":
      return "用强视觉符号呈现开场瞬间，制造悬念，画面中心主体明确，适合叠加大字标题";
    case "context":
      return "呈现人物面对选择或忙碌工作的场景，氛围克制真实，有代入感";
    case "problem":
      return "用对比鲜明的画面呈现常见误区与困扰，情绪略带紧张";
    case "point":
      return `用清晰的信息可视化、道具特写或场景演示来表现「${cutChars(joinLines(point), 28)}」`;
    case "proof":
      return "呈现井然有序的成果、工作台或成品陈列，氛围明亮可信，不要出现可读文字或伪造数据";
    case "twist":
      return "戏剧性转折的瞬间，光影从暗到亮，主体从画面边缘进入中心";
    case "cta":
      return "干净利落的收尾画面，主体面向镜头，留有清晰的行动提示空间";
    default:
      return "简洁有力的主视觉";
  }
}

/**
 * Offline copy template: original wording generated only from the user's
 * brief and the reference *structure* (roles + pacing). It never copies the
 * reference transcript.
 */
export function localScript(project: Project, brief: RemixBrief): ScriptResult {
  const refBeats = project.reference.beats;
  const T = brief.topic;
  const Ts = cutChars(T.replace(/\s+/g, " "), 11);
  const tone = brief.tone || "干脆、有冲击力";
  const pro = /专业|可信|理性/.test(tone);
  const casual = /轻松|幽默|温暖|治愈/.test(tone);
  const cta = cutChars(brief.cta || "关注我，了解更多", 28);
  const ctaSpeech = cutChars(joinLines(cta).replace(/[。.!！]+$/, ""), 26);
  const palette = (project.analysis.dominantColors?.length
    ? project.analysis.dominantColors
    : refBeats[0]?.palette ?? ["#ff5c35", "#8b7cff"]
  ).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c));
  const paletteText = palette.slice(0, 2).join("、") || "暖橙与深蓝";
  const vertical =
    project.source.aspect === "9:16" || project.source.aspect === "4:5"
      ? "竖版"
      : project.source.aspect === "16:9"
        ? "横版"
        : "方形";
  const givenPoints = splitSellingPoints(brief.sellingPoints);
  const audience = cutChars(brief.audience.trim(), 16);
  let pointIdx = 0;
  let hookHeadline = "";

  const beats: ScriptBeat[] = refBeats.map((rb, i) => {
    const dur = rb.endSec - rb.startSec;
    const role = rb.role;
    let headline = "";
    let subtitle = "";
    let narrationCandidates: string[] = [];
    let motion: Motion = "zoom-in";
    let description = "";
    let point = "";

    if (role === "hook") {
      headline = pro ? `关于${T}\n先讲清这几件事` : casual ? `${T}\n其实没你想的那么难` : `别再走弯路\n${T}`;
      hookHeadline = joinLines(headline);
      subtitle = pro ? "一条视频，讲清底层逻辑" : "先别划走，3 秒讲清楚";
      narrationCandidates = [`做${Ts}，别再靠感觉了。`, `做${Ts}，别再靠感觉了。今天一次讲清楚。`];
      motion = "zoom-in";
      description = "开场钩子：用大字标题直接抛出主题与冲突，画面高对比、强聚焦，先把注意力抓停。";
    } else if (role === "context") {
      headline = "方向不对\n努力白费";
      subtitle = "先看清楚问题在哪";
      narrationCandidates = [
        `做${Ts}，方向比努力更重要。`,
        `很多人做${Ts}，一开始方向就错了。`,
        `很多人做${Ts}，一开始方向就错了，越努力越白费。`,
      ];
      motion = "pan-right";
      description = "交代背景：在熟悉的场景里引出选择与误区，让观众快速代入。";
    } else if (role === "problem") {
      headline = "90% 的人\n第一步就错了";
      subtitle = `做${cutChars(T, 14)}也不例外`;
      narrationCandidates = [
        `做${Ts}，第一步就错了。`,
        `大多数人做${Ts}，第一步就错了。`,
        `大多数人做${Ts}，第一步就错了，后面越努力越白费。`,
      ];
      motion = "zoom-in";
      description = "放大痛点：用直接、带冲突感的表述指出常见误区，字幕节奏加快。";
    } else if (role === "point") {
      pointIdx++;
      point =
        pointIdx <= givenPoints.length
          ? givenPoints[pointIdx - 1]
          : DEFAULT_POINTS[(pointIdx - givenPoints.length - 1) % DEFAULT_POINTS.length];
      const cleanPoint = joinLines(point).replace(/[。.!！]+$/, "");
      const pSpeech = cutChars(cleanPoint, 22);
      headline = cleanPoint || DEFAULT_POINTS[0];
      subtitle = SUBTITLE_POINTS[(pointIdx - 1) % SUBTITLE_POINTS.length];
      narrationCandidates = [
        `第${cnNumber(pointIdx)}，${pSpeech}。`,
        `第${cnNumber(pointIdx)}点，${pSpeech}。记住这一条。`,
        `第${cnNumber(pointIdx)}点，${pSpeech}。这一点很多人都会忽略。`,
      ];
      motion = pointIdx % 2 === 0 ? "pan-left" : "zoom-in";
      description = `干货要点 ${pointIdx}：用画面把「${cutChars(cleanPoint, 24)}」具象化，信息密度高。`;
    } else if (role === "proof") {
      headline = "方向对了\n每一步都算数";
      subtitle = audience ? `尤其适合${audience}` : "把方法用在自己的内容上";
      narrationCandidates = [`方向对了，每一步都算数。`, `方向对了，方法和工具都用对，每一步都算数。`];
      motion = "zoom-out";
      description = "结果证明：用有序的成果陈列或工作台画面建立信任，不伪造数据与背书。";
    } else if (role === "twist") {
      headline = "真正拉开差距的\n是最后这一步";
      subtitle = "多数人忽略了";
      narrationCandidates = [
        `但真正拉开差距的，是最后一步。`,
        `但真正拉开差距的，往往不是努力，而是最后这一步。`,
      ];
      motion = "zoom-in";
      description = "反转：光影由暗到亮，打破前文预期，把注意力重新拉回来。";
    } else {
      headline = cta;
      subtitle = `${cutChars(T, 18)} · 现在就开始`;
      narrationCandidates = [`${ctaSpeech}。`, `${ctaSpeech}，我们下条视频见。`];
      motion = "zoom-in";
      description = "收束与行动：画面回归主体，留出清晰的行动提示空间，只给一个 CTA。";
    }

    if (headline === cta) hookHeadline = hookHeadline || joinLines(headline);
    const narration = fitNarration(narrationCandidates, dur);
    const visualPrompt = `${vertical} ${aspectLabel(project.source.aspect)} 主视觉，原创概念海报质感。主题：${T}。${roleVisual(role, point || headline)}。构图简洁，主体明确，高对比电影感光影，参考色调 ${paletteText}。画面中不要出现任何文字、字母、Logo 或水印。`;
    return {
      index: i,
      headline,
      subtitle,
      narration,
      visualPrompt,
      description,
      motion,
    };
  });

  const firstHook = beats[0]?.headline ? joinLines(beats[0].headline) : T;
  const title = cutChars(firstHook, 44, "…");
  const tags = uniq([`#${topicTag(T) || "内容创作"}`, "#短视频创作", "#AI工具"].filter((t) => t.length > 1));
  const caption = `${firstHook}\n${cutChars(ctaSpeech, 30)}\n${tags.join(" ")}`;
  return { title, caption, beats };
}

const AI_SCRIPT_SYSTEM = `你是一位擅长短视频爆款结构的编导。你会拿到一条参考视频的节奏骨架（每个镜头的时长、角色、原片画面描述与原片口播），以及用户的焕新需求。

你的任务：保留参考片的节奏与叙事结构，为用户创作一条全新的原创短视频脚本。

硬性要求：
1. 必须为每个镜头输出一条，数量与顺序严格一致，index 从 1 开始。
2. 文案必须原创，严禁复用参考口播或字幕中的独特措辞与句式；只学习结构、节奏与功能。
3. headline 是大字标题，最多两行（用 \\n 换行），每行尽量不超过 12 个汉字；要短、有冲击力、可一眼读完。
4. subtitle 是辅助说明，不超过 20 个汉字，不要和 headline 重复。
5. narration 是口播，必须能在该镜头时长内自然说完：中文按每秒约 4.5 个字估算，英文按每秒约 2.4 个词估算；宁短勿长。
6. 不得编造具体数据、疗效、收益承诺、权威背书或用户评价；不要使用“最”“第一”“保证”等绝对化用语。
7. visualPrompt 用中文描述该镜头的画面主体、场景、构图、光线与色调，明确“画面中不要出现任何文字、字母、Logo 或水印”。不要描述真实名人或受版权保护的角色。
8. motion 只能是 "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "static" 之一，配合镜头情绪。
9. 语言与用户 brief 的主要语言一致（默认简体中文）。

只输出一个 JSON 对象，不要输出 Markdown：
{"title":"视频标题，不超过 30 字","caption":"发布文案，含 2-4 个话题标签","beats":[{"index":1,"headline":"...","subtitle":"...","narration":"...","visualPrompt":"...","description":"这一镜的画面与作用","motion":"zoom-in"}]}`;

function buildAiUserPrompt(project: Project, brief: RemixBrief): string {
  const refBeats = project.reference.beats;
  const lines = refBeats.map((b) => {
    const dur = (b.endSec - b.startSec).toFixed(2);
    return [
      `【镜头 ${b.index + 1}】时长 ${dur}s · 角色 ${ROLE_META[b.role].label}(${b.role})`,
      `原片画面：${cutChars(joinLines(b.description), 200)}`,
      b.onScreenText ? `原片屏显文字：${cutChars(b.onScreenText, 160)}` : "",
      b.originalText ? `原片口播：${cutChars(b.originalText, 220)}` : "原片口播：未识别",
    ]
      .filter(Boolean)
      .join("\n");
  });
  return [
    "【用户的焕新需求】",
    `主题 / 产品：${brief.topic}`,
    `目标人群：${brief.audience || "未指定"}`,
    `核心卖点（每行一个）：\n${brief.sellingPoints || "未指定，请用通用的短视频创作建议，不要编造产品特性"}`,
    `语气风格：${brief.tone}`,
    `结尾行动引导：${brief.cta}`,
    "",
    "【参考视频的节奏骨架】",
    ...lines,
    "",
    `请输出恰好 ${refBeats.length} 个镜头的新脚本，保持每个镜头的时长节奏与叙事功能。`,
  ].join("\n\n");
}

async function aiScript(project: Project, brief: RemixBrief): Promise<ScriptResult> {
  const fallback = localScript(project, brief);
  const data = await chatJSON<any>({
    system: AI_SCRIPT_SYSTEM,
    user: buildAiUserPrompt(project, brief),
    temperature: 0.85,
  });
  if (!data || !Array.isArray(data.beats)) throw new Error("模型没有返回 beats 数组");
  const allowedMotions: Motion[] = ["zoom-in", "zoom-out", "pan-left", "pan-right", "static"];
  const str = (v: any, max: number, fallbackValue = ""): string => {
    const s = typeof v === "string" ? v.trim() : "";
    return s ? cutChars(s, max, "") : fallbackValue;
  };
  const raw: any[] = data.beats;
  const byIndex = new Map<number, any>();
  raw.forEach((b, order) => {
    let idx = Number.isInteger(b?.index) ? Number(b.index) - 1 : order;
    if (idx < 0 || idx >= project.reference.beats.length) idx = order;
    byIndex.set(idx, b);
  });
  const beats: ScriptBeat[] = fallback.beats.map((fb, i) => {
    const b = byIndex.get(i);
    if (!b) return fb;
    const headline = str(b.headline, 90, fb.headline).replace(/\r/g, "");
    const narration = str(b.narration, 320, fb.narration);
    return {
      index: i,
      headline: headline || fb.headline,
      subtitle: str(b.subtitle, 140, fb.subtitle),
      narration: narration || fb.narration,
      visualPrompt: str(b.visualPrompt, 1000, fb.visualPrompt),
      description: str(b.description, 300, fb.description),
      motion: allowedMotions.includes(b.motion) ? (b.motion as Motion) : fb.motion,
    };
  });
  return {
    title: cutChars(str(data.title, 60, fallback.title), 60),
    caption: str(data.caption, 500, fallback.caption),
    beats,
  };
}

async function generateScript(
  project: Project,
  brief: RemixBrief,
  requested: RemixRequestMode,
): Promise<{ script: ScriptResult; mode: RemixMode; warnings: string[] }> {
  const warnings: string[] = [];
  const llm = config.providers.llm.enabled;
  const wantAi = requested === "ai" || (requested === "auto" && llm);
  if (requested === "ai" && !llm) warnings.push("未配置文本模型，已改用本地模板生成文案。");
  if (wantAi) {
    try {
      const script = await aiScript(project, brief);
      return { script, mode: "ai", warnings };
    } catch (err) {
      warnings.push(`AI 文案生成失败，已回退本地模板：${shortError(err)}`);
    }
  }
  return { script: localScript(project, brief), mode: "local", warnings };
}

/* ------------------------------------------------------------------ */
/* Asset generation                                                    */
/* ------------------------------------------------------------------ */

function paletteForBeat(project: Project, beat: RemixBeat): string[] {
  const ref = project.reference.beats.find((b) => b.id === beat.refBeatId) ?? project.reference.beats[beat.index];
  return ref?.palette?.length ? ref.palette : project.analysis.dominantColors?.length ? project.analysis.dominantColors : ["#ff5c35", "#8b7cff"];
}

async function makeBeatVisual(
  project: Project,
  beat: RemixBeat,
  opts: { useAI: boolean; warnings: string[]; variant?: number },
): Promise<GeneratedAsset> {
  const dir = projectDir(project.id);
  const dims = cardDimensions(project);
  const outRel = `remix/beat_${pad2(beat.index + 1)}_bg.png`;
  const outAbs = path.join(dir, outRel);
  const palette = paletteForBeat(project, beat);
  let provider = DEMO_VISUAL_PROVIDER;
  let note: string | undefined = "本地演示画面：抽象动态图形（占位素材，可替换为你的图片或 AI 生图）";
  if (opts.useAI && config.providers.image.enabled) {
    try {
      await generateImage(beat.visualPrompt, outAbs);
      provider = config.providers.image.model;
      note = undefined;
    } catch (err) {
      opts.warnings.push(`第 ${beat.index + 1} 镜 AI 生图失败，已改用本地演示画面：${shortError(err)}`);
      await generateDemoCard({
        outPath: outAbs,
        width: dims.width,
        height: dims.height,
        index: beat.index,
        total: project.remix.beats.length,
        role: beat.role,
        palette,
        variant: opts.variant ?? Math.floor(Math.random() * 1_000_000),
      });
    }
  } else {
    await generateDemoCard({
      outPath: outAbs,
      width: dims.width,
      height: dims.height,
      index: beat.index,
      total: project.remix.beats.length,
      role: beat.role,
      palette,
      variant: opts.variant ?? Math.floor(Math.random() * 1_000_000),
    });
  }
  return {
    kind: "image",
    path: outRel,
    provider,
    prompt: beat.visualPrompt,
    mime: "image/png",
    updatedAt: nowIso(),
    note,
    width: dims.width,
    height: dims.height,
  };
}

async function makeBeatVoice(
  project: Project,
  beat: RemixBeat,
  opts: { local: LocalTtsInfo; warnings: string[]; label?: string },
): Promise<GeneratedAsset | undefined> {
  const text = beat.narration.trim();
  if (!text) return undefined;
  const dir = projectDir(project.id);
  const label = opts.label ?? `第 ${beat.index + 1} 镜`;
  const targetDur = beat.endSec - beat.startSec;
  const speaking = sanitizeForSpeech(text);

  if (config.providers.tts.enabled) {
    const rel = `remix/beat_${pad2(beat.index + 1)}_voice.mp3`;
    const abs = path.join(dir, rel);
    try {
      await synthesizeRemote(speaking, abs);
      await fitAudioToDuration(abs, targetDur);
      const dur = await probeDuration(abs);
      return {
        kind: "audio",
        path: rel,
        provider: config.providers.tts.model,
        updatedAt: nowIso(),
        forText: text,
        durationSec: round3(dur),
        mime: "audio/mpeg",
      };
    } catch (err) {
      opts.warnings.push(`${label}：模型配音失败${opts.local.available ? "，已尝试系统语音" : ""}：${shortError(err)}`);
    }
  }
  if (opts.local.available) {
    const rel = `remix/beat_${pad2(beat.index + 1)}_voice.wav`;
    const abs = path.join(dir, rel);
    const res = await synthesizeLocal(text, abs);
    if (res.ok) {
      await fitAudioToDuration(abs, targetDur);
      const dur = await probeDuration(abs);
      return {
        kind: "audio",
        path: rel,
        provider: LOCAL_TTS_LABEL,
        updatedAt: nowIso(),
        forText: text,
        durationSec: round3(dur),
        mime: "audio/wav",
      };
    }
    opts.warnings.push(`${label}：系统语音合成失败：${shortError(res.error ?? "未知错误")}`);
  }
  return undefined;
}

/**
 * Extend beats only when a voice-over needs a little more room. The rhythm
 * skeleton is preserved as long as the generated speech fits.
 */
export function reflowWithVoiceFit(beats: RemixBeat[]): void {
  let cursor = 0;
  for (const beat of beats) {
    const original = Math.max(0.3, beat.endSec - beat.startSec);
    const voiceDur = beat.voice?.durationSec ?? 0;
    const dur = Math.max(original, voiceDur > 0 ? voiceDur + 0.12 : 0);
    beat.startSec = round3(cursor);
    cursor += dur;
    beat.endSec = round3(cursor);
  }
  beats.forEach((b, i) => {
    b.index = i;
  });
}

/* ------------------------------------------------------------------ */
/* Remix pipeline                                                      */
/* ------------------------------------------------------------------ */

export async function runRemix(
  project: Project,
  briefInput: Partial<RemixBrief> | undefined,
  requested: RemixRequestMode,
  onProgress?: ProgressFn,
): Promise<void> {
  const remix = project.remix;
  if (remix.status === "running") throw new HttpError(409, "已有一个焕新任务正在进行中");
  remix.status = "running";
  remix.progress = 0;
  remix.stage = "准备焕新";
  remix.error = undefined;
  remix.warnings = [];
  const progress = async (stage: string, pct: number) => {
    remix.stage = stage;
    remix.progress = Math.max(0, Math.min(99, Math.round(pct)));
    onProgress?.(stage, remix.progress);
  };

  try {
    if (project.analysis.status !== "done" || !project.reference.beats.length) {
      throw new Error("请先完成参考视频的拆解");
    }
    const brief = normalizeBrief(briefInput);
    await saveProject(project);

    await progress("生成原创文案", 4);
    const generated = await generateScript(project, brief, requested);
    const warnings: string[] = [...generated.warnings];
    const beats: RemixBeat[] = project.reference.beats.map((rb, i) => {
      const sb = generated.script.beats[i] ?? localScript(project, brief).beats[i];
      return {
        id: `rem_${pad2(i + 1)}`,
        refBeatId: rb.id,
        index: i,
        startSec: rb.startSec,
        endSec: rb.endSec,
        role: rb.role,
        headline: sb.headline,
        subtitle: sb.subtitle,
        narration: sb.narration,
        visualPrompt: sb.visualPrompt,
        description: sb.description,
        motion: sb.motion,
        accent: ROLE_META[rb.role].color,
        asset: undefined,
        voice: undefined,
      };
    });
    remix.mode = generated.mode;
    remix.brief = brief;
    remix.title = generated.script.title;
    remix.caption = generated.script.caption;
    remix.beats = beats;
    remix.bgm = undefined;
    remix.warnings = warnings;
    remix.updatedAt = nowIso();
    await saveProject(project);
    await progress("生成原创文案", 16);

    // Visual assets
    const useAI = generated.mode === "ai" && config.providers.image.enabled;
    let doneVisuals = 0;
    await progress("生成画面素材", 18);
    await mapLimit(beats, 2, async (beat) => {
      beat.asset = await makeBeatVisual(project, beat, { useAI, warnings });
      doneVisuals++;
      remix.stage = "生成画面素材";
      remix.progress = 18 + Math.round((52 * doneVisuals) / beats.length);
      remix.warnings = uniq(warnings);
      await saveProject(project);
    });

    // Voice-overs
    const local = await detectLocalTts();
    const ttsAvailable = config.providers.tts.enabled || local.available;
    if (!ttsAvailable) {
      warnings.push("没有可用的配音引擎（未配置模型 TTS，也未检测到 Windows 系统语音）。成片将保持静音，可在编辑器中补充口播。");
    } else {
      await progress("生成配音", 72);
      let doneVoices = 0;
      await mapLimit(beats, 2, async (beat) => {
        const voice = await makeBeatVoice(project, beat, { local, warnings });
        if (voice) beat.voice = voice;
        doneVoices++;
        remix.stage = "生成配音";
        remix.progress = 72 + Math.round((16 * doneVoices) / beats.length);
        remix.warnings = uniq(warnings);
        await saveProject(project);
      });
      reflowWithVoiceFit(beats);
      remix.updatedAt = nowIso();
    }

    // Local beat bed
    if (config.localBgm) {
      await progress("铺设节拍底乐", 90);
      try {
        const rel = "remix/bgm.mp3";
        const abs = path.join(projectDir(project.id), rel);
        const duration = beats.length ? beats[beats.length - 1].endSec : project.source.durationSec;
        const res = await generateBeatBed({ outPath: abs, durationSec: duration });
        remix.bgm = {
          kind: "audio",
          path: rel,
          provider: LOCAL_BGM_PROVIDER,
          updatedAt: nowIso(),
          durationSec: res.durationSec,
          mime: "audio/mpeg",
          mood: "pulse",
          moodLabel: "暖色合成器 · 108 BPM",
          bpm: res.bpm,
          note: "本地合成的节拍铺底（占位 BGM），可在工程中替换或删除",
        };
      } catch (err) {
        warnings.push(`本地 BGM 生成失败，已跳过：${shortError(err)}`);
      }
    }

    await progress("校验时间线", 97);
    remix.warnings = uniq(warnings);
    remix.status = "done";
    remix.progress = 100;
    remix.stage = "完成";
    remix.error = undefined;
    remix.updatedAt = nowIso();
    if (generated.script.title) project.title = generated.script.title.slice(0, 80);
    remix.beats.forEach((b, i) => (b.index = i));
    await saveProject(project);
  } catch (err) {
    remix.status = "failed";
    remix.stage = "焕新失败";
    remix.error = errorMessage(err);
    await saveProject(project).catch(() => undefined);
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* Single-beat regeneration                                            */
/* ------------------------------------------------------------------ */

async function rewriteSingleBeat(project: Project, beat: RemixBeat, instruction: string): Promise<Partial<RemixBeat>> {
  const dur = beat.endSec - beat.startSec;
  const system = `你是一位短视频编导。请改写给定的单个镜头，保持该镜头的角色功能与时长限制。只输出 JSON 对象：{"headline":"大字标题，最多两行，用\\n换行","subtitle":"辅助说明","narration":"口播，需在时长内自然说完","visualPrompt":"画面提示词，不含文字/Logo","description":"画面与作用说明","motion":"zoom-in|zoom-out|pan-left|pan-right|static"}。必须原创，不编造数据或背书，不使用绝对化用语。`;
  const user = [
    `主题：${project.remix.brief?.topic ?? project.title}`,
    `目标人群：${project.remix.brief?.audience || "未指定"}`,
    `核心卖点：\n${project.remix.brief?.sellingPoints || "未指定"}`,
    `语气：${project.remix.brief?.tone || "干脆、有冲击力"}`,
    `结尾行动引导：${project.remix.brief?.cta || "关注我，了解更多"}`,
    "",
    `当前镜头：第 ${beat.index + 1} 镜，角色 ${ROLE_META[beat.role].label}(${beat.role})，时长 ${dur.toFixed(2)} 秒。`,
    `当前标题：${joinLines(beat.headline)}`,
    `当前副标题：${beat.subtitle}`,
    `当前口播：${beat.narration}`,
    instruction.trim() ? `改写要求：${cutChars(instruction.trim(), 200)}` : "改写要求：换一个更有记忆点的表达方式，但不要偏离角色功能。",
    `口播字数上限约 ${Math.max(7, Math.floor(dur * 4.5))} 个汉字。`,
  ].join("\n");
  const data = await chatJSON<any>({ system, user, temperature: 0.9 });
  const allowed: Motion[] = ["zoom-in", "zoom-out", "pan-left", "pan-right", "static"];
  const str = (v: any, max: number, fb: string) => {
    const s = typeof v === "string" ? v.trim() : "";
    return s ? cutChars(s, max, "") : fb;
  };
  return {
    headline: str(data?.headline, 90, beat.headline),
    subtitle: str(data?.subtitle, 140, beat.subtitle),
    narration: str(data?.narration, 320, beat.narration),
    visualPrompt: str(data?.visualPrompt, 1000, beat.visualPrompt),
    description: str(data?.description, 300, beat.description),
    motion: allowed.includes(data?.motion) ? (data.motion as Motion) : beat.motion,
  };
}

export async function runRegenerateBeat(
  project: Project,
  beatId: string,
  opts: { rewriteCopy?: boolean; instruction?: string } = {},
  onProgress?: ProgressFn,
): Promise<void> {
  const remix = project.remix;
  if (remix.status !== "done") throw new Error("当前项目还没有可编辑的成片，请先生成焕新版本");
  const beat = remix.beats.find((b) => b.id === beatId);
  if (!beat) throw new HttpError(404, "找不到这个镜头");
  const warnings = [...(remix.warnings ?? [])];
  let copyChanged = false;

  try {
    if (opts.rewriteCopy) {
      if (!config.providers.llm.enabled) throw new Error("未配置文本模型，无法改写文案");
      onProgress?.("AI 改写此镜", 12);
      const patch = await rewriteSingleBeat(project, beat, opts.instruction ?? "");
      Object.assign(beat, patch);
      copyChanged = true;
    }
    onProgress?.("重绘本镜画面", 35);
    beat.asset = await makeBeatVisual(project, beat, {
      useAI: config.providers.image.enabled,
      warnings,
      variant: Math.floor(Math.random() * 1_000_000),
    });

    onProgress?.("更新本镜配音", 68);
    const local = await detectLocalTts();
    if (config.providers.tts.enabled || local.available) {
      const voice = await makeBeatVoice(project, beat, { local, warnings, label: `第 ${beat.index + 1} 镜` });
      if (voice) beat.voice = voice;
      else if (copyChanged) warnings.push(`第 ${beat.index + 1} 镜文案已改写，但配音未能更新，请检查配音引擎。`);
    } else if (copyChanged) {
      warnings.push(`第 ${beat.index + 1} 镜文案已改写，但当前没有可用的配音引擎，原配音已与新文案不一致。`);
    }
    reflowWithVoiceFit(remix.beats);
    remix.warnings = uniq(warnings);
    remix.updatedAt = nowIso();
    onProgress?.("完成", 100);
    await saveProject(project);
  } catch (err) {
    remix.warnings = uniq([...warnings, `单镜重生成失败：${shortError(err)}`]);
    await saveProject(project).catch(() => undefined);
    throw err;
  }
}

/**
 * Refresh only one beat's visual from its current visualPrompt. Unlike
 * runRegenerateBeat this never rewrites copy, re-voices the beat or changes
 * the timeline; it is the lightweight action behind the AI preview box.
 */
export async function runGeneratePreview(
  project: Project,
  beatId: string,
  onProgress?: ProgressFn,
): Promise<void> {
  const remix = project.remix;
  if (remix.status !== "done") throw new Error("当前项目还没有可编辑的成片，请先生成焕新版本");
  const beat = remix.beats.find((b) => b.id === beatId);
  if (!beat) throw new HttpError(404, "找不到这个镜头");
  const warnings = [...(remix.warnings ?? [])];
  const useAI = config.providers.image.enabled;

  try {
    if (!beat.visualPrompt.trim()) {
      throw new HttpError(400, "请先填写画面提示词，再生成画面");
    }
    onProgress?.(useAI ? "AI 生成本镜画面" : "生成本地演示画面", 28);
    beat.asset = await makeBeatVisual(project, beat, {
      useAI,
      warnings,
      variant: Math.floor(Math.random() * 1_000_000),
    });
    onProgress?.("写入工程", 88);
    remix.warnings = uniq(warnings);
    remix.updatedAt = nowIso();
    onProgress?.("完成", 100);
    await saveProject(project);
  } catch (err) {
    remix.warnings = uniq([...warnings, `本镜画面预览生成失败：${shortError(err)}`]);
    await saveProject(project).catch(() => undefined);
    throw err;
  }
}

export { MOTION_LABELS, LOCAL_TTS_LABEL, LOCAL_BGM_PROVIDER, DEMO_VISUAL_PROVIDER };
