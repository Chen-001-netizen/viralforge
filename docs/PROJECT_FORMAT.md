# 工程格式（viralforge.project/0.1）

`data/projects/<id>/project.json` 是工作台的唯一事实来源；导出包根目录的 `project.json` 是导出时刻的快照。类型定义见 [`shared/types.ts`](../shared/types.ts)。

## 顶层结构

```jsonc
{
  "schema": "viralforge.project/0.1",
  "id": "pmy9j...",                  // 小写字母数字，用于目录名与 URL
  "title": "…",
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601",
  "source": { … },                   // 参考视频元数据
  "analysis": { … },                 // 拆解状态与摘要
  "reference": { "beats": [ … ] },   // 复刻蓝图（仅内部使用，不随导出包复制素材）
  "remix": { … },                    // 可编辑成片
  "render": { … },                   // 压平预览状态
  "exportState": { … }               // 导出包状态
}
```

## `source`

| 字段 | 说明 |
| --- | --- |
| `kind` | `upload` / `url` / `sample`。通过分享链接或直链导入的工程记为 `url`；`name` / `originalName` 取作品标题或链接文件名 |
| `name` / `originalName` | 展示用文件名 |
| `videoPath` | 相对工程目录，例如 `source/video.mp4` |
| `durationSec` / `width` / `height` / `fps` | ffprobe 读取（已考虑旋转元数据） |
| `hasAudio` / `sizeBytes` | 音频流与文件大小 |
| `rightsAcknowledged` | 上传时用户授权确认（示例项目自动为 true） |
| `aspect` | `9:16` / `16:9` / `1:1` / `4:5` / `other` |

## `analysis`

`status`：`pending` / `running` / `done` / `failed`；`progress` 0–100；`stage` 为中文步骤名。其余字段：

- `usedLLM` / `usedASR` / `usedVision`：实际使用的能力（视觉解析成功才会置 `usedLLM` / `usedVision`）。
- `cutCount` / `avgShotSec` / `pacing`（`slow` / `medium` / `fast`）。
- `styleTags`、`dominantColors`、`summary`、`hookAnalysis`。
- `originalText`、`transcriptSource`（`user` / `asr` / `sample` / `none`）、`referenceText`（上传时粘贴的输入，保留用于重试拆解）。
- `warnings`：拆解过程中的非致命问题。

## `reference.beats[]`

| 字段 | 说明 |
| --- | --- |
| `id` / `index` | `ref_01` 等；`index` 从 0 开始 |
| `startSec` / `endSec` | 连续、覆盖 `[0, duration]` |
| `role` | `hook` / `context` / `problem` / `point` / `proof` / `twist` / `cta` |
| `roleReason` | 角色来源：本地启发式或 AI 视觉拆解 |
| `keyframe` | `reference/beat_01.jpg`（720px 宽） |
| `palette` | 最多 4 个强调色（十六进制） |
| `description` / `visualStyle` | 画面描述 / 风格 |
| `originalText` | 该镜口播（识别或粘贴文本对齐） |
| `onScreenText` | 视觉模型读取到的屏显文字（可选） |
| `brightness` / `saturation` | 关键帧统计，0–1 |
| `energy` | 该镜音频 RMS 归一化值，0–1 |

## `remix`

```jsonc
{
  "status": "none | pending | running | done | failed",
  "progress": 0, "stage": "…", "error": "…",
  "mode": "local | ai",
  "brief": { "topic": "", "audience": "", "sellingPoints": "", "tone": "", "cta": "" },
  "title": "成片标题", "caption": "发布文案与话题标签",
  "beats": [ … ],
  "bgm": { "kind": "audio", "path": "remix/bgm.mp3", "provider": "local-synth", "…": "…" },
  "warnings": [],
  "updatedAt": "ISO-8601"            // 渲染 / 导出的新鲜度基准
}
```

`remix.beats[]`：

| 字段 | 说明 |
| --- | --- |
| `id` | `rem_01` 等（与参考镜头的 `refBeatId` 关联） |
| `index` | 顺序，从 0 开始；顺序可变 |
| `startSec` / `endSec` | 连续时间线；可由用户编辑或配音适配而延长 |
| `role` | 可编辑的叙事角色 |
| `headline` / `subtitle` | 大字标题（可含 `\n`）/ 副标题 |
| `narration` | 口播文本 |
| `visualPrompt` / `description` / `motion` / `accent` | 画面提示词、导演说明、运动、强调色 |
| `asset` | `{ kind:"image", path:"remix/beat_01_bg.png", provider, prompt?, updatedAt, note?, width?, height? }` |
| `voice` | `{ kind:"audio", path:"remix/beat_01_voice.wav", provider, updatedAt, forText, durationSec }` |

`brief.sellingPoints` 为多行文本（每行一个卖点）。

## 状态与新鲜度

```jsonc
// render
{ "status": "none | running | done | failed", "progress": 0, "stage": "…",
  "previewPath": "render/preview.mp4", "previewUpdatedAt": "ISO-8601",
  "sourceVersion": "渲染时的 remix.updatedAt" }
```

```jsonc
// exportState
{ "status": "none | running | done | failed", "progress": 0, "stage": "…",
  "filename": "viralforge-ai.zip", "generatedAt": "ISO-8601",
  "formats": [ … ], "sourceVersion": "导出时的 remix.updatedAt", "sizeBytes": 0 }
```

- 预览新鲜 ⇔ `render.status === "done" && render.sourceVersion === remix.updatedAt`。
- 导出新鲜 ⇔ `exportState.status === "done" && exportState.sourceVersion === remix.updatedAt`。
- 正在运行的任务用 `status` / `progress` / `stage` 表示；`failed` 时 `error` 保存可读中文原因。

## 规范资产命名

```text
reference/beat_01.jpg              参考关键帧（仅内部，不进导出包）
reference/audio-16k.wav            ASR 用中间音频（仅内部）
remix/beat_01_bg.png               背景图（AI 生图 / demo / 上传替换可能为 .jpg/.webp）
remix/beat_01_voice.wav|.mp3       配音
remix/bgm.mp3                      本地合成 BGM
render/frame_01.png                压平预览的合成帧
render/preview.mp4                 压平预览
render/clips/beat_01.mp4           无字分镜片段
```

导出包会重命名为 `assets/beat_XX_bg.<ext>`、`assets/beat_XX_voice.<ext>`、`assets/beat_XX.mp4`、`assets/bgm.<ext>`；Remotion 工程使用 `public/assets/` 下的同名副本，并在 `src/timeline.ts` 中用 `assets/...` 引用。

## 版本演进约定

- 保持向后兼容地新增可选字段；破坏性变更必须提升 `schema` 版本并附带迁移脚本。
- 前端与后端都通过共享类型约束；如手工修改 `project.json`，请确保时间线连续且素材路径位于工程目录内。
- 不建议手工删除 `render` / `exportState` 字段，工作台和导出器都依赖它们判断新鲜度。
