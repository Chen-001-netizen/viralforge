import type { Project, RemixBeat } from "../../shared/types.ts";
import { MOTION_LABELS, ROLE_META, aspectLabel, formatTime, pad2 } from "../../shared/meta.ts";
import { beatBgName, beatClipName, beatVoiceName, bgmName } from "./naming.ts";

/* ------------------------------------------------------------------ */
/* SRT                                                                 */
/* ------------------------------------------------------------------ */

function charLen(text: string): number {
  return Array.from(text).length;
}

export function srtTime(sec: number): string {
  const total = Math.max(0, Math.round(sec * 1000));
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(h)}:${two(m)}:${two(s)},${String(ms).padStart(3, "0")}`;
}

export function splitCues(text: string, maxChars = 22): string[] {
  const clean = text.replace(/\r/g, "").replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const clauses = clean.split(/(?<=[。！？!?；;，,])/).map((s) => s.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const clause of clauses) {
    if (!current) {
      current = clause;
    } else if (charLen(current + clause) <= maxChars) {
      current += clause;
    } else {
      chunks.push(current);
      current = clause;
    }
  }
  if (current) chunks.push(current);
  const out: string[] = [];
  for (const chunk of chunks) {
    const chars = Array.from(chunk);
    if (chars.length <= maxChars + 10) {
      out.push(chunk);
      continue;
    }
    for (let i = 0; i < chars.length; i += maxChars) {
      const part = chars.slice(i, i + maxChars).join("").trim();
      if (part) out.push(part);
    }
  }
  return out;
}

export function buildSrt(project: Project): string {
  const blocks: string[] = [];
  let cue = 1;
  for (const beat of project.remix.beats) {
    const text = beat.narration.trim() || [beat.headline.replace(/\n/g, " "), beat.subtitle].filter(Boolean).join(" · ");
    const chunks = splitCues(text, 22);
    if (!chunks.length) continue;
    const beatDur = Math.max(0.2, beat.endSec - beat.startSec);
    const totalChars = chunks.reduce((s, c) => s + charLen(c), 0) || 1;
    let cursor = beat.startSec;
    chunks.forEach((chunk) => {
      const dur = Math.max(0.2, (beatDur * charLen(chunk)) / totalChars);
      const start = cursor;
      const end = Math.min(beat.endSec, cursor + dur);
      cursor = end;
      blocks.push(`${cue++}\n${srtTime(start)} --> ${srtTime(end)}\n${chunk}\n`);
    });
  }
  return blocks.join("\n").trimEnd() + "\n";
}

/* ------------------------------------------------------------------ */
/* Markdown helpers                                                    */
/* ------------------------------------------------------------------ */

function cell(value: string | undefined): string {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "<br>")
    .trim();
}

function beatRange(beat: RemixBeat): string {
  return `${beat.startSec.toFixed(2)}–${beat.endSec.toFixed(2)}s`;
}

export function buildScriptMarkdown(project: Project): string {
  const brief = project.remix.brief;
  const title = project.remix.title ?? project.title;
  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push("");
  const total = project.remix.beats.length ? project.remix.beats[project.remix.beats.length - 1].endSec : 0;
  lines.push(
    `> ${project.remix.beats.length} 个镜头 · ${total.toFixed(1)} 秒 · ${aspectLabel(project.source.aspect)} · 生成于 ${new Date().toISOString().slice(0, 10)}`,
  );
  lines.push("");
  if (brief) {
    lines.push("## 焕新设定");
    lines.push("");
    lines.push(`- **主题 / 产品**：${brief.topic}`);
    lines.push(`- **目标人群**：${brief.audience || "未指定"}`);
    lines.push(`- **语气风格**：${brief.tone}`);
    lines.push(`- **结尾行动引导**：${brief.cta}`);
    lines.push("- **核心卖点**：");
    for (const p of brief.sellingPoints.split(/\n+/).map((s) => s.trim()).filter(Boolean)) {
      lines.push(`  - ${p}`);
    }
    lines.push("");
  }
  lines.push("## 分镜脚本");
  lines.push("");
  lines.push("| # | 时间 | 角色 | 大字标题 | 副标题 | 口播 |");
  lines.push("|---|------|------|----------|--------|------|");
  project.remix.beats.forEach((b, i) => {
    lines.push(
      `| ${pad2(i + 1)} | ${beatRange(b)} | ${ROLE_META[b.role].label} | ${cell(b.headline)} | ${cell(b.subtitle)} | ${cell(b.narration)} |`,
    );
  });
  lines.push("");
  lines.push("## 发布文案");
  lines.push("");
  lines.push("```text");
  lines.push(project.remix.caption ?? "");
  lines.push("```");
  lines.push("");
  lines.push("## 音轨");
  lines.push("");
  lines.push(
    `- **口播**：${project.remix.beats.filter((b) => b.voice).length}/${project.remix.beats.length} 个镜头已生成${project.remix.beats.find((b) => b.voice) ? `（${project.remix.beats.find((b) => b.voice)!.voice!.provider}）` : ""}`,
  );
  if (project.remix.bgm) lines.push(`- **BGM**：${project.remix.bgm.moodLabel ?? "本地合成节拍"}（${project.remix.bgm.provider}，占位素材，可替换）`);
  else lines.push("- **BGM**：未添加");
  lines.push("");
  lines.push("> 本脚本由 ViralForge 基于参考片的节奏骨架重写。请在使用前核对事实、授权与平台规则，并按需标注 AI 生成内容。");
  lines.push("");
  return lines.join("\n");
}

export function buildStoryboardMarkdown(project: Project): string {
  const title = project.remix.title ?? project.title;
  const lines: string[] = [`# 分镜板 · ${title}`, ""];
  lines.push("> 画面为不含大字的背景素材；标题与副标题在编辑器 / Remotion 工程中可改。预览成片见根目录 `preview.mp4`。");
  lines.push("");
  project.remix.beats.forEach((b, i) => {
    lines.push(`## ${pad2(i + 1)} · ${ROLE_META[b.role].label}（${beatRange(b)}，${(b.endSec - b.startSec).toFixed(2)}s）`);
    lines.push("");
    const bg = beatBgName(b, i);
    lines.push(`![镜头 ${pad2(i + 1)} 背景](assets/${bg})`);
    lines.push("");
    lines.push(`- **大字标题**：${b.headline.replace(/\n/g, " / ")}`);
    lines.push(`- **副标题**：${b.subtitle}`);
    lines.push(`- **口播**：${b.narration || "（无）"}`);
    lines.push(`- **镜头运动**：${MOTION_LABELS[b.motion]}`);
    lines.push(`- **素材**：\`assets/${bg}\`${beatVoiceName(b, i) ? ` · 配音 \`assets/${beatVoiceName(b, i)}\`` : ""} · 剪辑片段 \`assets/${beatClipName(i)}\``);
    lines.push(`- **画面提示词**：${b.visualPrompt}`);
    lines.push("");
  });
  return lines.join("\n");
}

export function buildPromptsMarkdown(project: Project): string {
  const title = project.remix.title ?? project.title;
  const lines: string[] = [`# 画面提示词 · ${title}`, ""];
  lines.push("> 用于在任意生图 / 生视频模型中重绘镜头。所有提示词都要求不出现文字、字母、Logo 与水印，文字由剪辑层单独添加。");
  lines.push("");
  project.remix.beats.forEach((b, i) => {
    lines.push(`## ${pad2(i + 1)} · ${ROLE_META[b.role].label}（${beatRange(b)}）`);
    lines.push("");
    lines.push("```text");
    lines.push(b.visualPrompt);
    lines.push("```");
    lines.push("");
    if (b.description) lines.push(`构图意图：${b.description}`);
    lines.push("");
  });
  return lines.join("\n");
}

function csvCell(value: string | number | undefined): string {
  const s = String(value ?? "").replace(/\r?\n/g, " ").replace(/"/g, '""');
  return `"${s}"`;
}

export function buildShotlistCsv(project: Project): string {
  const header = [
    "镜号",
    "开始秒",
    "结束秒",
    "时长秒",
    "角色",
    "大字标题",
    "副标题",
    "口播",
    "画面提示词",
    "镜头运动",
    "背景素材",
    "配音素材",
    "剪辑片段",
  ];
  const rows = [header.map(csvCell).join(",")];
  project.remix.beats.forEach((b, i) => {
    rows.push(
      [
        i + 1,
        b.startSec.toFixed(2),
        b.endSec.toFixed(2),
        (b.endSec - b.startSec).toFixed(2),
        ROLE_META[b.role].label,
        b.headline.replace(/\n/g, " / "),
        b.subtitle,
        b.narration,
        b.visualPrompt,
        MOTION_LABELS[b.motion],
        `assets/${beatBgName(b, i)}`,
        beatVoiceName(b, i) ? `assets/${beatVoiceName(b, i)}` : "",
        `assets/${beatClipName(i)}`,
      ]
        .map(csvCell)
        .join(","),
    );
  });
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

export function buildBundleReadme(project: Project): string {
  const title = project.remix.title ?? project.title;
  const total = project.remix.beats.length ? project.remix.beats[project.remix.beats.length - 1].endSec : 0;
  const generated = new Date().toISOString().slice(0, 10);
  return `# ${title} — ViralForge 可编辑工程包

生成于 ${generated} · ${project.remix.beats.length} 个镜头 · ${total.toFixed(1)} 秒 · ${aspectLabel(project.source.aspect)}

> 这不是一条只能播放的成片，而是一整个可以继续修改的工程。

## 包里有什么

\`\`\`text
.
├─ preview.mp4            当前版本压平后的预览成片（H.264 / AAC）
├─ cover.png              首镜封面帧
├─ project.json           ViralForge 规范工程（可回到工作台继续编辑）
├─ timeline.otio          OpenTimelineIO 时间线（画面 / 口播 / BGM 三轨）
├─ captions.srt           按口播生成的字幕
├─ script.md              完整脚本、分镜表与发布文案
├─ storyboard.md          带背景图的分镜板
├─ shotlist.csv           镜头清单（Excel / 表格可直接打开）
├─ prompts.md             每个镜头的画面提示词
├─ assets/                背景图、配音、无字分镜片段、BGM
└─ remotion/              可逐帧编辑的 Remotion (React + TypeScript) 工程
   ├─ src/Replica.tsx     画面、标题、字幕、动效与音轨都在这里
   ├─ src/timeline.ts     自动生成的时间线数据
   └─ public/assets/      工程引用的素材副本
\`\`\`

## 最快看到可编辑版本

\`\`\`bash
cd remotion
npm install
npm run studio      # 打开 Remotion Studio，逐帧预览
npm run render      # 渲染成 out/replica.mp4
\`\`\`

- 改**文案**：编辑 \`remotion/src/timeline.ts\` 里的 \`headline\` / \`subtitle\` / \`narration\`。
- 改**样式**：编辑 \`remotion/src/Replica.tsx\`（字号、位置、动效、颜色）。
- 换**素材**：替换 \`remotion/public/assets/\` 下同名文件，或在时间线里改路径。
- 重新配音：回到 ViralForge 工作台修改文案后点“重新生成本镜”，或把你自己的配音放到 \`public/assets/\` 并更新 \`voice\` 路径。

> Remotion 是独立开源项目，生产使用请遵守其许可条款。渲染机需要安装中文字体（如 Noto Sans CJK / 思源黑体），否则中文可能显示为方框。

## 在剪辑软件里继续剪

- 用支持 **OpenTimelineIO** 的工具导入 \`timeline.otio\`。不同软件与版本对 OTIO 的支持程度不同；导入后请检查素材是否自动链接到 \`assets/\`。
- 时间线里的 \`assets/beat_XX.mp4\` 是**无字**的画面片段（每镜一个，静态背景、无转场）。标题与动效请用 \`captions.srt\` + 你偏好的字体重建，或直接用 Remotion 工程。
- 口播在 \`assets/beat_XX_voice.*\`，BGM 在 \`assets/bgm.*\`（若生成）。\`preview.mp4\` 里的文字是压平预览，不要用它继续剪辑。
- 视频比例为 ${aspectLabel(project.source.aspect)}，${project.remix.beats.length} 个镜头，逐镜时长见 \`shotlist.csv\`。

## 关于素材与权利

- 工程包**不包含参考视频原片与参考关键帧**，只保留节奏结构与你的焕新内容。
- 画面素材：${uniqueProviders(project.remix.beats.map((b) => b.asset?.provider).filter(Boolean) as string[]).join("、") || "无"}。
- 配音：${uniqueProviders(project.remix.beats.map((b) => b.voice?.provider).filter(Boolean) as string[]).join("、") || "未生成"}。
- BGM：${project.remix.bgm ? `${project.remix.bgm.moodLabel ?? "本地合成"}（占位素材，建议替换为已授权音乐）` : "未添加"}。
- 如使用了第三方模型（文本 / 生图 / TTS / ASR），生成内容还受对应模型服务条款约束；公开发布前请核对事实、取得必要授权，并遵守当地关于 AI 生成内容标识的规定。
- 请勿用本工具复制他人受保护的画面、口播或声音，或用于冒充、误导、侵权。结构可以学习，内容需要原创。
`;
}

function uniqueProviders(values: string[]): string[] {
  return [...new Set(values)];
}

export function buildRemotionEditingGuide(project: Project): string {
  const total = project.remix.beats.length ? project.remix.beats[project.remix.beats.length - 1].endSec : 0;
  return `# 编辑说明

本工程由 ViralForge 导出，共 ${project.remix.beats.length} 个镜头 / ${total.toFixed(1)} 秒。

## 结构

- \`src/index.ts\` — Remotion 入口
- \`src/Root.tsx\` — 注册名为 \`Replica\` 的 Composition
- \`src/timeline.ts\` — 全部镜头数据（时间、文案、颜色、动效、素材路径）
- \`src/Replica.tsx\` — 画面与排版组件（React）
- \`public/assets/\` — 背景图、配音、BGM

## 常见修改

| 想改什么 | 改哪里 |
|----------|--------|
| 大字标题 / 副标题 / 口播 | \`src/timeline.ts\` |
| 每镜时长 | \`timeline.ts\` 的 \`startFrame\` / \`durationInFrames\`（或回到工作台改时长后重新导出） |
| 字号、位置、配色 | \`src/Replica.tsx\` |
| 镜头运动 | \`timeline.ts\` 的 \`motion\` 字段 |
| 背景 / 配音 / BGM | 替换 \`public/assets/\` 中同名文件，或改路径 |
| 画幅 / 帧率 | \`Root.tsx\` 里的 \`width\` / \`height\` / \`fps\`，并同步 \`timeline.ts\` |

改完后：

\`\`\`bash
npm run studio   # 实时预览
npm run render   # 导出 out/replica.mp4
\`\`\`

> 标题与口播的修改只影响画面/字幕；\`voice\` 指向的音频不会自动重新配音。请替换对应音频，或回 ViralForge 重新生成后导出。
`;
}
