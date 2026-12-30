# 模型接入（可选）

ViralForge 不绑定任何厂商。默认配置下不会发起任何模型请求；下表中的能力都可以单独启用或关闭。**文本 / 视觉模型推荐直接在应用内连接**；生图、TTS、ASR 与启动基线仍可用 `.env` 配置。

## 一步接入文本模型（推荐）

不用编辑 `.env`。在首页点右上角 **「本地模式 · 接入模型」**（或导航里的 **模型**）→ 选提供商 → 粘贴一行 API 密钥 → **「连接并测试」**。验证通过后立即生效并保存到本机，首页顶部胶囊、模型窗口和焕新弹窗会显示提供商图标与已连接状态。操作截图见 [README](../README.md#一步接入模型v03-新增)。

![模型连接窗口](screenshots/07-model-connect.png)

- **支持的预设**（`shared/models.ts`）：

  | 提供商 | 默认 Base URL | 默认模型 | 视觉 |
  | --- | --- | --- | --- |
  | DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | 否（纯文本） |
  | OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | 是 |
  | 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | 否（`qwen-vl-*` 视为支持） |
  | 自定义 | 用户填写 | 用户填写 | 非纯文本模型默认视为支持 |

- **连接测试**：先请求 `GET {base}/models`；`401/403` 视为密钥无效，`429` 视为额度或频率受限。如果网关不支持 `/models` 并返回其他错误，会回退一次最小 `POST {base}/chat/completions`（`max_tokens: 1`；返回 400 时去掉可选参数重试）。只有验证通过才保存，失败不会覆盖已有连接。
- **存储与优先级**：连接保存在 `data/settings.json`（schema `viralforge.settings/0.1`，本地明文，POSIX 下写入权限 `0600`；`data/` 已加入 `.gitignore`）。它优先于 `.env` 的 `REPLICA_LLM_*`。在应用内「断开连接」会删除该文件并恢复 `.env` 的 LLM 基线。如果连接来自 `.env`，窗口会显示它，但不能在窗口中删除。
- **密钥保护**：`GET /api/settings/models` 只返回掩码（例如 `sk-••••1234`）和连接状态，不返回完整密钥；密钥不会进入导出包，也不会回写到 `.env`。注意这是本机明文文件而非系统钥匙串，共享电脑上请使用独立的系统账户并保护 `data/` 目录。
- **只接管 LLM**：应用内连接只修改运行时文本模型；生图、TTS、ASR 不会随之切换，仍按 `.env` 配置或本地回退运行。一次只连接一个文本模型，切换提供商会替换当前连接。
- **纯文本模型**：DeepSeek 预设会被拆解流程明确识别为纯文本模型，跳过关键帧画面语义解析并在 `analysis.warnings` 中说明；AI 改写文案、标题与画面提示词仍可用。其他网关若实际不支持视觉，会再走原有错误回退。
- **验证范围**：连接、保存、重启加载、图标显示与断开流程都用**本地模拟网关**测过；本仓库没有真实 API Key，未对真实 DeepSeek / OpenAI / 通义千问端点做联网实测。若真实端点失败，先看弹窗里的 HTTP 状态与错误提示，再检查 Base URL、模型名与密钥。

## 通过 .env 配置（高级）

在项目根目录创建 `.env`（可复制 `.env.example`），修改后重启后端。配置状态可以在首页右上角「模型」或工作台查看；密钥不会回显到前端，也不会写进导出包。若同时在应用内保存了连接，应用内连接优先于这里的 `REPLICA_LLM_*`。

```dotenv
REPLICA_LLM_BASE_URL=https://api.openai.com/v1
REPLICA_LLM_API_KEY=sk-...
REPLICA_LLM_MODEL=gpt-4o-mini
```

所有能力都走 **OpenAI 兼容**的 HTTP 接口：

| 能力 | 调用 | 备注 |
| --- | --- | --- |
| 文本 / 视觉 | `POST {base}/chat/completions` | 先尝试 `response_format: {type:"json_object"}`；若网关返回 400/422 则去掉该字段重试一次。视觉解析会在 user message 里附加 `image_url` data URL（关键帧缩略图）。 |
| 生图 | `POST {base}/images/generations` | 兼容 `data[0].b64_json` 与 `data[0].url`；遇到尺寸不支持会尝试配置尺寸 → `1024x1536` → `1024x1024`。 |
| 配音 | `POST {base}/audio/speech` | 请求 mp3；`input` 为清理过 Markdown 标记的口播。 |
| 语音识别 | `POST {base}/audio/transcriptions` | 先使用 `response_format=verbose_json` 以拿到逐句时间戳；不支持时退回 `json`。 |

## 单镜「生成预览」与生图

「成片工程」右侧的 **AI 生成预览** 卡片包含画面、提示词和「生成预览」按钮。点击按钮会调用 `POST /api/projects/:id/beats/:beatId/generate-preview`，只更新该镜的 `asset`，不会改文案、配音或时间线：

- **配置了生图模型**（`REPLICA_IMAGE_*`，或启动时提供了 `REPLICA_LLM_*` 作为复用基线）：卡片显示「AI 生图 · 模型名」，请求 `POST {base}/images/generations`，使用当前提示词生成新画面；生成失败会写入 `remix.warnings` 并回退本地演示画面。
- **没有配置生图模型**：卡片显示「本地演示」，按钮会生成新的本地演示画面，流程不会卡住。此时应用内连接 DeepSeek 等文本模型不会让生图自动可用——DeepSeek 是纯文本模型，生图需要独立的 OpenAI 兼容生图接口。
- **只改画面**：如果也想更新配音，请用「重新生成本镜」。两者都会把 `remix.updatedAt` 更新，因此需要重新渲染 / 导出预览成片。

## 复用与关闭

- 生图 / TTS / ASR 的 `BASE_URL`、`API_KEY` **默认复用 LLM 的值**；可分别用 `REPLICA_IMAGE_*`、`REPLICA_TTS_*`、`REPLICA_ASR_*` 覆盖。
- 这里的复用发生在启动时，基于 `.env` 中的 `REPLICA_LLM_*`。如果 `.env` 没有配置 LLM Key、只在应用内连接了 DeepSeek，生图 / TTS / ASR 不会自动获得该 Key：它们仍处于关闭 / 本地回退状态，除非在 `.env` 单独提供各自的 `REPLICA_*_BASE_URL`、`REPLICA_*_API_KEY` 与模型（或 `.env` 里本就配了 `REPLICA_LLM_*` 作为基线）。
- 若要显式关闭某个能力，设置其模型为 `off` / `none` / `disabled`（大小写不敏感）：

  ```dotenv
  REPLICA_LLM_BASE_URL=https://api.deepseek.com/v1
  REPLICA_LLM_API_KEY=sk-...
  REPLICA_LLM_MODEL=deepseek-chat
  REPLICA_IMAGE_MODEL=off     # 只用演示画面
  REPLICA_TTS_MODEL=off       # 用 Windows 系统语音（若可用）
  REPLICA_ASR_MODEL=off       # 上传时手动粘贴参考文案
  ```

- 只支持文本的网关（没有视觉能力）时：DeepSeek 预设会直接跳过视觉解析并记录提示；其他网关会尝试发送关键帧，失败后记录 `analysis.warnings` 并回退本地拆解。
- 图片 / TTS 调用失败不会阻断生成：每镜会回退到本地演示画面 / 系统语音，并写入 `remix.warnings`。
- 如果不需要视觉理解、只想要 AI 文案，使用 DeepSeek 等纯文本模型即可，不会浪费一次无效的视觉调用。

## 常见接入示例

> 以下为 `.env` 配置写法示例，服务可用性与模型名称以各厂商当期文档为准；本仓库只用本地回退路径和本地模拟网关做过自动化测试，未使用真实厂商 Key。

- **OpenAI 或兼容网关**

  ```dotenv
  REPLICA_LLM_BASE_URL=https://api.openai.com/v1
  REPLICA_LLM_API_KEY=sk-...
  REPLICA_LLM_MODEL=gpt-4o-mini
  ```

- **本地 OpenAI 兼容网关**（比如本地模型服务器，不需要真实密钥时随便填一个非空值）

  ```dotenv
  REPLICA_LLM_BASE_URL=http://127.0.0.1:11434/v1
  REPLICA_LLM_API_KEY=local
  REPLICA_LLM_MODEL=your-local-model
  REPLICA_IMAGE_MODEL=off
  REPLICA_TTS_MODEL=off
  REPLICA_ASR_MODEL=off
  ```

  `REPLICA_LLM_BASE_URL` 是后端访问的地址，**不要**指向浏览器的跨域地址；Vite 代理只代理 `/api` 与 `/media`。

- **只做 AI 文案 + 系统语音**：只配置 `REPLICA_LLM_*`，并把 `REPLICA_IMAGE_MODEL=off`；在焕新弹窗选「AI 生成」。

## 提示词与安全

- 系统提示词要求模型：保持镜头数量与顺序、不复制参考口播的独特措辞、不编造数据 / 背书、不使用绝对化用语、画面提示词避免文字 / Logo / 水印与真实名人。
- 模型输出仍可能出错；导出前的「直读 + 编辑」就是为此设计的。请人工核对事实、授权与平台规则。
- 只有配置模型并实际触发调用时，才会把参考关键帧缩略图、参考文案或音频发送给对应服务；本地模板模式不会。
- 不要在 issue、截图或导出包里泄露 `REPLICA_*_API_KEY`。
- 应用内连接的完整密钥只保存在本机 `data/settings.json`；界面和 API 只显示掩码。请不要把 `data/` 提交到 Git 或分享给他人（仓库已默认忽略它）。

## 分享链接解析（不调用模型）

首页的「直接分享解析」把分享文案变成可分析视频，默认不需要模型或密钥：

- **抖音**：内置解析器（`server/douyin.ts`）。从 `v.douyin.com` 短链接或含视频 ID 的链接中找到公开分享页（`www.iesdouyin.com/share/video/<id>/`），用移动端 User-Agent 读取页面里的 `window._ROUTER_DATA`，拿到标题、作者与分享页提供的视频流（720p 左右，保留水印），再流式下载到 `data/tmp/`。不使用 Cookie / 登录、不伪造签名、不将 `playwm` 改成去水印地址；图文作品会明确拒绝。
- **其他平台**：先用受限的直链下载尝试；如果返回的是网页，则交给 yt-dlp。可配置：

  ```dotenv
  # 使用已有可执行文件（Windows 例如 yt-dlp.exe）
  REPLICA_YTDLP_PATH=D:/Tools/yt-dlp.exe
  # 禁止首次使用时自动从 GitHub 下载
  REPLICA_YTDLP_AUTO_DOWNLOAD=off
  # 可选：替换官方下载地址（镜像）
  REPLICA_YTDLP_DOWNLOAD_URL=
  # 通用平台优先选择不超过该高度的视频（在平台支持范围内）
  REPLICA_SHARE_MAX_HEIGHT=1080
  ```

  未指定 `REPLICA_YTDLP_PATH` 时，首次解析非抖音链接会把官方 Release 的对应平台二进制下载到 `data/bin/yt-dlp(.exe)` 并缓存；下载约 24–41MB，网络慢时需等待。可用 `pnpm` 之外的方式手动下载也可以，只需让 `REPLICA_YTDLP_PATH` 指向它。
- **限制**：只处理公开可访问内容（不提供 Cookie / 账号登录传递）；需要登录、付费、DRM 或验证码的内容无法解析。yt-dlp 的站点支持与可用性随上游版本变化；抖音页面结构也可能变化。失败时请改用上传本地视频。
- **大小**：直链与抖音下载受 `REPLICA_MAX_UPLOAD_MB`（默认 200MB）限制；yt-dlp 使用同一上限，超过上限时通常不下载并报错。`REPLICA_SHARE_MAX_HEIGHT` 只控制 yt-dlp 的格式偏好，抖音分享页提供的清晰度由平台决定。
