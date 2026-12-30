# 模型接入（可选）

ViralForge 不绑定任何厂商。默认配置下不会发起任何模型请求；下表中的能力都可以单独启用或关闭。

## 配置方式

在项目根目录创建 `.env`（可复制 `.env.example`），修改后重启后端。配置状态可以在首页右上角「模型配置」或工作台顶部查看；密钥不会回显到前端，也不会写进导出包。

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

## 复用与关闭

- 生图 / TTS / ASR 的 `BASE_URL`、`API_KEY` **默认复用 LLM 的值**；可分别用 `REPLICA_IMAGE_*`、`REPLICA_TTS_*`、`REPLICA_ASR_*` 覆盖。
- 若要显式关闭某个能力，设置其模型为 `off` / `none` / `disabled`（大小写不敏感）：

  ```dotenv
  REPLICA_LLM_BASE_URL=https://api.deepseek.com/v1
  REPLICA_LLM_API_KEY=sk-...
  REPLICA_LLM_MODEL=deepseek-chat
  REPLICA_IMAGE_MODEL=off     # 只用演示画面
  REPLICA_TTS_MODEL=off       # 用 Windows 系统语音（若可用）
  REPLICA_ASR_MODEL=off       # 上传时手动粘贴参考文案
  ```

- 只支持文本的网关（没有视觉能力）时，拆解前会尝试发送关键帧；失败后记录的 `analysis.warnings` 会说明已回退本地拆解。
- 图片 / TTS 调用失败不会阻断生成：每镜会回退到本地演示画面 / 系统语音，并写入 `remix.warnings`。
- 如果不需要视觉理解、只想要 AI 文案，也可以使用纯文本模型；它仍会尝试视觉解析并回退。

## 常见接入示例

> 以下为配置写法示例，服务可用性与模型名称以各厂商当期文档为准；本仓库只用本地回退路径做过自动化测试。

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
