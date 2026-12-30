import path from "node:path";
import { config } from "./config.ts";
import { projectDir, saveProject } from "./store.ts";
import { computeBeatEnergy, detectSceneCuts, extractAudioWav, extractKeyframe, round3 } from "./ffmpeg.ts";
import { analyzeImageStats, resizeForLLM } from "./media.ts";
import { chatJSON, transcribeAudio, type AsrSegment } from "./providers.ts";
import { ROLE_META, ROLE_ORDER, aspectLabel, pacingLabel, pad2 } from "../shared/meta.ts";
import { MODEL_PROVIDERS, inferProviderId, providerSupportsVision } from "../shared/models.ts";
import type { AnalysisState, BeatRole, Project, ReferenceBeat, TranscriptSource } from "../shared/types.ts";
import { cutChars, errorMessage, mapLimit, shortError, stripToSentences, uniq } from "./utils.ts";

export interface BeatBoundary {
  startSec: number;
  endSec: number;
}

export interface BoundaryOptions {
  minShotSec: number;
  maxBeats: number;
}

/** Position-based role heuristic used when no vision model is available. */
export function guessRoles(n: number): BeatRole[] {
  if (n <= 0) return [];
  if (n === 1) return ["hook"];
  if (n === 2) return ["hook", "cta"];
  if (n === 3) return ["hook", "point", "cta"];
  if (n === 4) return ["hook", "problem", "point", "cta"];
  if (n === 5) return ["hook", "problem", "point", "proof", "cta"];
  if (n === 6) return ["hook", "context", "problem", "point", "proof", "cta"];
  if (n === 7) return ["hook", "context", "problem", "point", "twist", "proof", "cta"];
  const roles: BeatRole[] = new Array(n).fill("point");
  roles[0] = "hook";
  roles[1] = "context";
  roles[2] = "problem";
  roles[n - 1] = "cta";
  roles[n - 2] = "proof";
  const twistAt = Math.max(3, Math.min(n - 3, Math.floor((n - 1) * 0.6)));
  if (twistAt > 2 && twistAt < n - 2) roles[twistAt] = "twist";
  return roles;
}

/**
 * Turn raw scene-cut timestamps into a small, editable set of contiguous
 * beats. Very short fragments are merged, and overly fragmented videos are
 * reduced to `maxBeats`.
 */
export function buildBeatBoundaries(cutTimes: number[], durationSec: number, opts: BoundaryOptions): BeatBoundary[] {
  const duration = Math.max(0.3, round3(durationSec));
  const sorted = [...cutTimes]
    .filter((t) => Number.isFinite(t) && t > 0.35 && t < duration - 0.35)
    .sort((a, b) => a - b);
  const cuts: number[] = [];
  for (const t of sorted) {
    if (!cuts.length || t - cuts[cuts.length - 1] > 0.25) cuts.push(t);
  }
  let segs: Array<[number, number]> = [];
  let prev = 0;
  for (const t of cuts) {
    if (t - prev > 0.2) {
      segs.push([prev, t]);
      prev = t;
    }
  }
  segs.push([prev, duration]);

  const splitEvenly = (count: number) => {
    const n = Math.max(2, count);
    const arr: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) arr.push([(duration * i) / n, (duration * (i + 1)) / n]);
    return arr;
  };

  const hasRealCuts = segs.length > 1;
  if (!hasRealCuts && duration > 4.5) {
    segs = splitEvenly(Math.min(opts.maxBeats, Math.max(2, Math.round(duration / 2.8))));
  }

  const mergeAt = (i: number) => {
    segs[i] = [segs[i][0], segs[i + 1][1]];
    segs.splice(i + 1, 1);
  };

  let guard = 0;
  while (segs.length > 1 && guard++ < 500) {
    const lengths = segs.map(([s, e]) => e - s);
    const minLen = Math.min(...lengths);
    if (minLen >= opts.minShotSec) break;
    const idx = lengths.indexOf(minLen);
    if (idx === 0) mergeAt(0);
    else if (idx === segs.length - 1) mergeAt(idx - 1);
    else mergeAt(lengths[idx - 1] <= lengths[idx + 1] ? idx - 1 : idx);
  }

  guard = 0;
  while (segs.length > opts.maxBeats && guard++ < 500) {
    let best = 0;
    let bestLen = Infinity;
    for (let i = 0; i < segs.length - 1; i++) {
      const merged = segs[i + 1][1] - segs[i][0];
      if (merged < bestLen) {
        bestLen = merged;
        best = i;
      }
    }
    mergeAt(best);
  }

  const out: BeatBoundary[] = [];
  for (let i = 0; i < segs.length; i++) {
    const start = i === 0 ? 0 : round3(segs[i][0]);
    const end = i === segs.length - 1 ? duration : round3(segs[i][1]);
    if (end - start > 0.05) out.push({ startSec: start, endSec: round3(end) });
  }
  return out;
}

/** Map a pasted script onto beats. Equal line counts are mapped 1:1. */
export function assignTextToBeats(text: string, beats: Array<{ startSec: number; endSec: number }>): string[] {
  const trimmed = text.replace(/\r/g, "").trim();
  if (!trimmed) return beats.map(() => "");
  const lines = trimmed
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (lines.length === beats.length) return lines;
  const sentences = stripToSentences(trimmed);
  const out: string[][] = beats.map(() => []);
  if (!sentences.length) return beats.map(() => "");
  const total = beats[beats.length - 1].endSec || 1;
  let bi = 0;
  sentences.forEach((s, i) => {
    const target = ((i + 0.5) / sentences.length) * total;
    while (bi < beats.length - 1 && target > beats[bi].endSec) bi++;
    out[bi].push(s);
  });
  return out.map((parts) => parts.join(""));
}

export function assignSegmentsToBeats(
  segments: AsrSegment[],
  beats: Array<{ startSec: number; endSec: number }>,
): string[] {
  const out: string[][] = beats.map(() => []);
  for (const seg of segments) {
    const mid = (seg.start + seg.end) / 2;
    let idx = 0;
    for (let i = 0; i < beats.length; i++) {
      if (mid >= beats[i].startSec && mid < beats[i].endSec) {
        idx = i;
        break;
      }
      if (i === beats.length - 1) idx = i;
    }
    out[idx].push(seg.text.trim());
  }
  return out.map((parts) => parts.join(" ").replace(/\s+/g, " ").trim());
}

type ProgressFn = (stage: string, progress: number) => void;

function localTags(project: Project, beats: ReferenceBeat[], pacing: "slow" | "medium" | "fast"): string[] {
  const avgLight = beats.reduce((s, b) => s + (b.brightness ?? 0.5), 0) / Math.max(1, beats.length);
  const avgSat = beats.reduce((s, b) => s + (b.saturation ?? 0.3), 0) / Math.max(1, beats.length);
  const tags = [
    aspectLabel(project.source.aspect),
    pacingLabel(pacing),
    avgLight >= 0.58 ? "明亮" : avgLight <= 0.36 ? "暗调" : "均衡影调",
    avgSat >= 0.46 ? "高饱和" : avgSat <= 0.2 ? "克制色彩" : "自然色彩",
  ];
  if (beats[0] && beats[0].endSec - beats[0].startSec <= 2.2) tags.push("短开场");
  return tags;
}

function localSummary(beats: ReferenceBeat[], pacing: "slow" | "medium" | "fast"): string {
  const total = beats.length ? beats[beats.length - 1].endSec : 0;
  const avg = total / Math.max(1, beats.length);
  const first = beats[0];
  const longest = beats.reduce((a, b) => (b.endSec - b.startSec > a.endSec - a.startSec ? b : a), beats[0]);
  const firstDur = first ? first.endSec - first.startSec : 0;
  const pct = total ? Math.round((firstDur / total) * 100) : 0;
  return `共 ${beats.length} 个镜头，平均每镜 ${avg.toFixed(1)} 秒，整体${pacingLabel(pacing)}。开场镜头 ${firstDur.toFixed(1)} 秒（占全片 ${pct}%），最长镜头是第 ${(longest?.index ?? 0) + 1} 镜（${(longest ? longest.endSec - longest.startSec : 0).toFixed(1)} 秒）。`;
}

function buildVisionPrompt(beats: ReferenceBeat[], project: Project): string {
  const lines = beats
    .map(
      (b) =>
        `${b.index + 1}. 时间 ${b.startSec.toFixed(2)}-${b.endSec.toFixed(2)}s（${(b.endSec - b.startSec).toFixed(2)}s） | 本地推测角色：${ROLE_META[b.role].label}(${b.role}) | 主色：${b.palette.join(" ")}`,
    )
    .join("\n");
  const roles = ROLE_ORDER.map((r) => `${r}=${ROLE_META[r].label}`).join("，");
  return [
    `这是一条${aspectLabel(project.source.aspect)}参考视频，时长 ${project.source.durationSec.toFixed(1)} 秒，共 ${beats.length} 个镜头。`,
    "关键帧图片按镜头顺序附在文字之后。",
    "",
    "镜头列表：",
    lines,
    "",
    "请拆解这条视频的结构。只输出一个 JSON 对象，不要输出 Markdown 代码块或额外说明：",
    `{"summary":"用一两句话概括这条视频的结构与节奏","hookAnalysis":"分析开场钩子和整体节奏，指出可复用的结构手法","styleTags":["风格标签，3-6 个"],"beats":[{"index":1,"role":"hook","description":"这个镜头的画面内容、构图与叙事作用","onScreenText":"画面里清晰可见的文字；没有就留空字符串","visualStyle":"画面风格与色调"}]}`,
    "",
    "要求：",
    `- role 只能从以下枚举中选择：${roles}。`,
    "- 必须为每个镜头输出一条 beats，index 从 1 开始，与上面的序号一致。",
    "- description 要具体，描述画面主体、景别、动作、色调与它承担的叙事功能。",
    "- onScreenText 只抄写画面中清晰可辨的文字；不确定就留空，不要编造。",
    "- 不要猜测真实人物的身份、年龄、健康状况等隐私或敏感属性。",
    "- 用简体中文回答。",
  ].join("\n");
}

function localShotDescription(role: BeatRole, dur: number, brightness: number, saturation: number): string {
  const light = brightness >= 0.58 ? "明亮" : brightness <= 0.36 ? "暗调" : "中等亮度";
  const sat = saturation >= 0.46 ? "高饱和" : saturation <= 0.2 ? "低饱和" : "自然色彩";
  return `${ROLE_META[role].label}镜头 · 时长 ${dur.toFixed(1)} 秒 · ${light}画面 / ${sat}。本地模式仅识别镜头与节奏；配置视觉模型后会自动解析画面语义。`;
}

function mergeVisionResult(data: any, beats: ReferenceBeat[]): { summary?: string; hookAnalysis?: string; styleTags: string[] } {
  const out: { summary?: string; hookAnalysis?: string; styleTags: string[] } = { styleTags: [] };
  if (!data || typeof data !== "object") return out;
  if (typeof data.summary === "string" && data.summary.trim()) out.summary = data.summary.trim().slice(0, 600);
  if (typeof data.hookAnalysis === "string" && data.hookAnalysis.trim()) out.hookAnalysis = data.hookAnalysis.trim().slice(0, 800);
  if (Array.isArray(data.styleTags)) {
    out.styleTags = data.styleTags
      .filter((t: any) => typeof t === "string" && t.trim())
      .map((t: string) => t.trim().slice(0, 24))
      .slice(0, 6);
  }
  const rawBeats: any[] = Array.isArray(data.beats) ? data.beats.filter((b: any) => b && typeof b === "object") : [];
  const zeroBased = rawBeats.length > 0 && rawBeats.every((b) => typeof b.index === "number" && b.index >= 0 && b.index < beats.length) && rawBeats.some((b) => b.index === 0);
  rawBeats.forEach((rb, order) => {
    let idx = Number.isInteger(rb.index) ? rb.index - (zeroBased ? 0 : 1) : order;
    if (idx < 0 || idx >= beats.length) idx = order;
    const beat = beats[idx];
    if (!beat) return;
    if (typeof rb.role === "string" && (ROLE_ORDER as string[]).includes(rb.role)) {
      beat.role = rb.role as BeatRole;
      beat.roleReason = "AI 视觉拆解";
    }
    if (typeof rb.description === "string" && rb.description.trim()) beat.description = rb.description.trim().slice(0, 420);
    if (typeof rb.onScreenText === "string") beat.onScreenText = rb.onScreenText.trim().slice(0, 300);
    if (typeof rb.visualStyle === "string" && rb.visualStyle.trim()) beat.visualStyle = rb.visualStyle.trim().slice(0, 200);
  });
  return out;
}

/**
 * Run the full reference analysis pipeline. The project is persisted after
 * every stage so the studio can show live progress.
 */
export async function runAnalysis(project: Project, onProgress?: ProgressFn): Promise<void> {
  const a: AnalysisState = project.analysis;
  const priorSource: TranscriptSource = a.transcriptSource ?? "none";
  a.status = "running";
  a.progress = 0;
  a.stage = "读取视频信息";
  a.error = undefined;
  a.warnings = [];
  a.usedLLM = false;
  a.usedASR = false;
  a.usedVision = false;
  await saveProject(project);

  const setProgress = async (stage: string, progress: number): Promise<void> => {
    a.stage = stage;
    a.progress = Math.max(0, Math.min(99, Math.round(progress)));
    onProgress?.(stage, a.progress);
    await saveProject(project);
  };

  try {
    const dir = projectDir(project.id);
    const video = path.join(dir, project.source.videoPath);
    const duration = project.source.durationSec;
    await setProgress("读取视频信息", 4);

    // 1) Scene cuts
    await setProgress("切分镜头", 9);
    let cuts: number[] = [];
    try {
      cuts = await detectSceneCuts(video, config.sceneThreshold, duration);
    } catch (err) {
      a.warnings.push(`镜头检测出现问题，已改用均匀切分：${shortError(err)}`);
    }
    const boundaries = buildBeatBoundaries(cuts, duration, {
      minShotSec: config.minShotSec,
      maxBeats: config.maxBeats,
    });
    await setProgress("切分镜头", 28);

    // 2) Keyframes + palettes
    await setProgress("提取关键帧与主色", 33);
    const roles = guessRoles(boundaries.length);
    const beats: ReferenceBeat[] = new Array(boundaries.length);
    let doneFrames = 0;
    await mapLimit(
      boundaries.map((b, i) => ({ b, i })),
      3,
      async ({ b, i }) => {
        const keyframe = `reference/beat_${pad2(i + 1)}.jpg`;
        const mid = (b.startSec + b.endSec) / 2;
        let stats = { palette: ["#ff5c35", "#8b7cff", "#d8ff4f", "#4dd6c1"], brightness: 0.5, saturation: 0.3 };
        try {
          await extractKeyframe(video, mid, path.join(dir, keyframe));
          stats = await analyzeImageStats(path.join(dir, keyframe));
        } catch (err) {
          a.warnings.push(`第 ${i + 1} 镜关键帧提取失败：${shortError(err)}`);
        }
        const durationBeat = b.endSec - b.startSec;
        const role = roles[i] ?? "point";
        beats[i] = {
          id: `ref_${pad2(i + 1)}`,
          index: i,
          startSec: b.startSec,
          endSec: b.endSec,
          role,
          roleReason: "本地启发式：按镜头位置、时长与叙事位置推断",
          keyframe,
          palette: stats.palette,
          description: localShotDescription(role, durationBeat, stats.brightness, stats.saturation),
          originalText: "",
          energy: 0.35,
          brightness: round3(stats.brightness),
          saturation: round3(stats.saturation),
        };
        doneFrames++;
        await setProgress("提取关键帧与主色", 33 + (27 * doneFrames) / boundaries.length);
      },
    );

    // 3) Energy + pacing
    await setProgress("分析节奏与音频能量", 62);
    let energy = boundaries.map(() => 0.35);
    if (project.source.hasAudio) {
      energy = await computeBeatEnergy(video, boundaries);
    }
    beats.forEach((b, i) => {
      b.energy = energy[i] ?? 0.35;
    });
    const avg = duration / Math.max(1, beats.length);
    const pacing: "slow" | "medium" | "fast" = avg <= 2.0 ? "fast" : avg <= 3.4 ? "medium" : "slow";
    if (duration > 15 * 60) {
      a.warnings.push(
        `参考视频约 ${Math.round(duration / 60)} 分钟，属于长视频：当前版本面向短视频，会按最多 ${beats.length} 个节拍拆解；后续生成、渲染预览和导出会明显更慢。`,
      );
    }

    // 4) Transcript
    await setProgress("识别口播文案", 68);
    const preSource = priorSource;
    a.transcriptSource = "none";
    let transcriptSource: TranscriptSource = "none";
    let transcriptText = (a.referenceText ?? "").trim();
    let asrSegments: AsrSegment[] = [];
    let asrText = "";
    if (transcriptText) {
      transcriptSource = preSource === "sample" ? "sample" : "user";
    } else if (config.providers.asr.enabled) {
      if (project.source.hasAudio) {
        try {
          const wav = path.join(dir, "reference/audio-16k.wav");
          await extractAudioWav(video, wav);
          await setProgress("识别口播文案", 74);
          const res = await transcribeAudio(wav);
          asrText = res.text;
          asrSegments = res.segments;
          transcriptText = res.text;
          transcriptSource = res.text || res.segments.length ? "asr" : "none";
          a.usedASR = transcriptSource === "asr";
          if (!transcriptText && asrSegments.length) transcriptText = asrSegments.map((s) => s.text).join(" ");
        } catch (err) {
          a.warnings.push(`语音识别失败，已跳过口播文案：${shortError(err)}`);
        }
      } else {
        a.warnings.push("参考视频没有音频流，无法进行语音识别。");
      }
    } else {
      a.warnings.push("未配置语音识别（ASR），口播文案未识别。上传时可粘贴参考文案，或配置 REPLICA_ASR_* 后重试。");
    }
    if (transcriptSource !== "none" && (transcriptText || asrSegments.length)) {
      const assigned = asrSegments.length
        ? assignSegmentsToBeats(asrSegments, beats)
        : assignTextToBeats(transcriptText, beats);
      beats.forEach((b, i) => {
        b.originalText = assigned[i] ?? "";
      });
      a.originalText = transcriptText || asrSegments.map((s) => s.text).join(" ");
      a.transcriptSource = transcriptSource;
    } else if (asrText) {
      a.transcriptSource = "none";
    }
    await setProgress("识别口播文案", 78);

    // 5) Vision model (optional)
    await setProgress("理解画面与结构", 81);
    const tags = localTags(project, beats, pacing);
    let summary = localSummary(beats, pacing);
    let hookAnalysis =
      "以上为本地结构拆解：基于镜头切换、时长、主色与音频能量计算，不代表对画面语义的完整理解。配置视觉模型后可获得逐镜画面解读。";
    let styleTags = tags;
    const llmRuntime = config.providers.llm as unknown as {
      enabled: boolean;
      baseUrl: string;
      model: string;
      providerId?: string;
      vision?: boolean;
    };
    const llmProviderId =
      llmRuntime.providerId && llmRuntime.providerId in MODEL_PROVIDERS
        ? (llmRuntime.providerId as keyof typeof MODEL_PROVIDERS)
        : inferProviderId(llmRuntime.baseUrl, llmRuntime.model);
    const visionCapable =
      typeof llmRuntime.vision === "boolean"
        ? llmRuntime.vision
        : providerSupportsVision(llmProviderId, llmRuntime.model);
    if (llmRuntime.enabled) {
      if (!visionCapable) {
        a.warnings.push(
          `当前文本模型（${MODEL_PROVIDERS[llmProviderId]?.label ?? llmRuntime.model}）不进行图片理解，已跳过画面语义解析；不影响用 AI 改写文案与生成提示词。`,
        );
      } else {
        try {
          await setProgress("理解画面与结构", 83);
          const images = await mapLimit(beats, 2, async (b) => {
            try {
              return await resizeForLLM(path.join(dir, b.keyframe));
            } catch {
              return "";
            }
          });
          const usableImages = images.filter(Boolean);
          const data = await chatJSON<any>({
            system:
              "你是严谨的短视频结构分析师。只根据提供的镜头元数据和关键帧中可观察到的信息作答，不猜测人物身份或隐私，不编造不可见文字与数据。只输出 JSON。",
            user: buildVisionPrompt(beats, project),
            images: usableImages.length ? usableImages : undefined,
            temperature: 0.25,
          });
          const merged = mergeVisionResult(data, beats);
          if (merged.summary) summary = merged.summary;
          if (merged.hookAnalysis) hookAnalysis = merged.hookAnalysis;
          if (merged.styleTags.length) styleTags = uniq([...merged.styleTags, ...tags]);
          a.usedLLM = true;
          a.usedVision = usableImages.length > 0;
        } catch (err) {
          a.warnings.push(`AI 画面解析失败，已回退本地拆解：${shortError(err)}`);
        }
      }
    }

    await setProgress("生成复刻蓝图", 94);
    const counts = new Map<string, number>();
    for (const b of beats) for (const c of b.palette) counts.set(c, (counts.get(c) ?? 0) + 1);
    const dominantColors = [...counts.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([c]) => c)
      .slice(0, 5);

    beats.sort((x, y) => x.index - y.index);
    project.reference.beats = beats;
    a.cutCount = beats.length;
    a.avgShotSec = Math.round(avg * 100) / 100;
    a.pacing = pacing;
    a.styleTags = uniq(styleTags).slice(0, 8);
    a.dominantColors = dominantColors;
    a.summary = summary;
    a.hookAnalysis = hookAnalysis;
    if (!a.originalText && transcriptText) a.originalText = cutChars(transcriptText, 8000);
    a.status = "done";
    a.progress = 100;
    a.stage = "完成";
    a.error = undefined;
    onProgress?.(a.stage, 100);
    await saveProject(project);
  } catch (err) {
    a.status = "failed";
    a.error = errorMessage(err);
    a.stage = "拆解失败";
    a.warnings = uniq([...(a.warnings ?? []), a.error]);
    await saveProject(project).catch(() => undefined);
    throw err;
  }
}
