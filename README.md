# ViralForge · 爆款复刻工坊

**开源 AI 爆款视频复刻工具：一键拆解节奏，重写成你的原创内容，导出可继续编辑的工程。**

[![License: MIT](https://img.shields.io/badge/License-MIT-d8ff4f.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%E2%89%A522.12-4dd6c1.svg)](package.json)
[![Remotion render verified](https://img.shields.io/badge/Remotion%20render-verified-ff5c35.svg)](#已验证什么)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-8b7cff.svg)](CONTRIBUTING.md)
[![GitHub](https://img.shields.io/badge/GitHub-Chen--001--netizen%2Fviralforge-181717.svg)](https://github.com/Chen-001-netizen/viralforge)

> **只学结构，不搬内容。** 参考片只用来理解镜头顺序、切点、节奏与叙事角色；导出工程不包含参考视频原片与关键帧。

![ViralForge 首页](docs/screenshots/01-home-hero.png)

| 拆解蓝图 | 成片工程（逐镜精修） |
| --- | --- |
| ![拆解蓝图](docs/screenshots/03-blueprint.png) | ![成片工程](docs/screenshots/02-studio-remix.png) |

---

## 为什么做这个

大多数“AI 视频工具”交付的是一条压平的 MP4：标题改不了、节奏动不了、画面换不掉，想微调只能重来。

ViralForge 的交付物是**工程**：

1. **拆开**一条参考视频：镜头切点、时长、音频能量、主色、逐镜角色、口播文案（识别或粘贴）。
2. **换成你的**：填主题、人群、卖点、语气与行动引导，按原片节奏重写原创脚本与画面提示词，并生成画面 / 配音 / BGM。
3. **逐镜精修**：在时间线编辑器里改文案、时长、角色、动效、强调色；替换素材；重绘单镜；自动保存。
4. **导出可编辑工程**：Remotion（React + TSX）工程、OpenTimelineIO 时间线、SRT、脚本、分镜、镜头清单、提示词、素材与压平预览。

它**不是**搬运 / 去水印 / 换脸 / 抄袭工具：不绕过登录、付费或访问限制，不剥离水印，不输出参考视频原片，也不替你把别人的口播改几个字。直接分享解析只读取公开可访问的分享页面，只下载你有权使用的公开视频。

## 核心特性

- **直接分享解析（v0.2 新增）**：把抖音「分享 → 复制链接」得到的**整段分享文案**直接粘到首页，自动提取链接、解析并下载公开视频，接着进入拆解——不用先保存视频再上传。抖音分享链接内置解析；其他平台（B站、小红书、快手、微博、YouTube 等）自动尝试 yt-dlp。
- **一步接入模型（v0.3 新增）**：不用改 `.env`。点右上角「接入模型」，选择 DeepSeek / OpenAI / 通义千问 / 自定义 OpenAI 兼容接口，粘贴一行 API 密钥并点「连接并测试」。连接成功后，顶部和弹窗会显示对应提供商图标与「已连接」，AI 改写随即可用。
- **AI 生成预览与播放控制（v0.4 新增）**：右侧「AI 生成预览」把**画面、提示词和一个「生成预览」按钮**放在一起，只更新本镜画面，不改配音与时长；播放键缩小移到预览画面底部中央，画面底边新增可拖动的预览进度条。未配置生图模型时按钮会生成新的本地演示画面，配置 `REPLICA_IMAGE_*` 后自动变为 AI 生图。
- **Windows 一键启动（v0.4.1 新增）**：把源文件发给好友，解压后双击 `start-viralforge.bat` 即可；脚本会自动准备便携 Node.js、安装依赖、构建并打开浏览器，不需要会命令行，也不需要改你的服务或共享数据。
- **一键拆解**：ffmpeg 镜头切分（可调灵敏度）、关键帧提取、主色板、音频能量、节奏与角色推断；可选接入 ASR 与视觉模型。
- **两种焕新模式**
  - `本地模板`：零 API Key、完全离线可用（演示画面 + Windows 系统配音 + 本地合成节拍）。
  - `AI 生成`：任意 OpenAI 兼容的文本 / 视觉 / 生图 / TTS / ASR 服务；失败自动回退本地能力。
- **工作室编辑器**：9:16 / 16:9 画幅预览播放器（带声音，悬浮播放键与预览进度条）、时间线、逐镜属性面板、AI 生成预览、自动保存、单镜重生成、上传替换背景、重新渲染预览。
- **可编辑导出**：Remotion 工程、OTIO 三轨时间线、SRT、Markdown 脚本 / 分镜板、CSV 镜头清单、画面提示词、规范工程 JSON。
- **本地优先**：视频与工程存在本机 `./data`；只有你主动配置并触发模型调用时，才会把关键帧 / 文案等发送给对应服务。
- **开源、可插拔**：MIT 许可；模型接入、导出器与模板都是普通 TypeScript 模块，方便替换与扩展。

## 快速开始

环境要求：**Node.js ≥ 22.12**（我们在 Node 24 上验证）、npm 或 pnpm；Windows / macOS / Linux。首次安装需要联网下载依赖（含 ffmpeg 二进制）。

```bash
git clone https://github.com/Chen-001-netizen/viralforge.git
cd viralforge

# 用 npm
npm install
npm run dev            # 前端 http://127.0.0.1:5173 · API http://127.0.0.1:8787

# 或 pnpm（推荐）
pnpm install
pnpm dev
```

如果 pnpm 拦截了安装脚本（`esbuild` / `ffmpeg-static`），允许后重装：

```bash
pnpm approve-builds --all
pnpm rebuild esbuild ffmpeg-static
```

生产模式（单端口托管构建后的前端与 API）：

```bash
npm run build
npm start              # http://127.0.0.1:8787
```

不配置任何模型也能跑完整条流程：打开首页 → 点 **用示例视频试试** → 在焕新弹窗里点 **生成我的版本** → 逐镜编辑 → 渲染预览 → 导出工程。  
也可以不保存视频，直接在首页粘贴抖音分享文案，点 **解析分享并拆解**。
想用 AI 改写文案：点首页右上角 **本地模式 · 接入模型** → 连接 DeepSeek → 粘贴一行 API Key → 连接并测试，即可看到 DeepSeek 图标与已连接状态。
也可以直接跑命令行演示（约 20 秒，生成一个示例工程与工程包）：

```bash
pnpm demo              # 或 npx tsx scripts/demo.ts
```

仓库里另外附了一份已经导出好的示例工程包：[`examples/viralforge-demo-export.zip`](examples/viralforge-demo-export.zip)（约 24MB，由 `pnpm demo` 生成）。解压后进入 `remotion/` 即可体验可编辑工程。

> 中文字体：Windows 会自动使用微软雅黑 / Bahnschrift；Linux / macOS 若 Canvas 或 Remotion 渲染中文出现方框，请安装 Noto Sans CJK / 思源黑体。  
> 本地系统配音仅支持 Windows（SAPI，内置中文语音如 Microsoft Huihui）。其他系统可在 `.env` 配置模型 TTS，或保持静音并在工程里补配音。

## 分享给好友（Windows 一键启动，v0.4.1 新增）

**不要把自己浏览器里的 `127.0.0.1:8787` 发给好友**——这个地址只指向你本机。想让好友真正上手使用，最稳妥的是给他一份源文件，让他在自己的电脑上运行一份独立实例：

1. 把项目压缩包发给好友（可以从 GitHub 页面 **Code → Download ZIP**，或使用分享者给你的 `ViralForge-Windows-Starter.zip`）。
2. 好友解压到普通文件夹，双击 **`start-viralforge.bat`**。
3. 第一次会自动下载便携 Node.js、安装依赖、构建前端并启动；随后自动打开 `http://127.0.0.1:8787`。以后每次双击即可，启动很快。

好友不需要安装 Node.js、不需要敲命令、不需要改 `.env`。他也可以在自己的 **「接入模型」** 窗口粘贴自己的 API Key；他的工程数据只保存在他的 `data/` 文件夹里，不会看到你的工程或密钥。这个模式也不会把你的电脑暴露到网络。

详细步骤和常见问题（SmartScreen、端口占用、重新安装）见 [docs/WINDOWS-START.md](docs/WINDOWS-START.md)。首次启动需要联网下载 Node.js 和依赖，建议预留约 1GB 磁盘空间。

## 一步接入模型（v0.3 新增）

想把拆解和文案交给 AI？不用改 `.env`，也不用重启：

1. 打开首页，点右上角 **「本地模式 · 接入模型」**（或导航里的 **模型**）。
2. 在「模型」窗口点 **连接 DeepSeek**。想用别家就点「添加模型提供商」，选 OpenAI、通义千问，或其他 OpenAI 兼容接口。
3. 点 **「去 DeepSeek 开放平台复制 API Key」**，复制后粘贴到密钥框（一行即可；也可点输入框里的「粘贴」），然后点 **「连接并测试」**。
4. 验证成功后，弹窗和首页右上角会显示 **DeepSeek 鲸鱼图标 +「DeepSeek 已连接 · deepseek-chat」**。之后在焕新弹窗选「AI 生成」，或在单镜里点「AI 改写」即可。

![模型连接窗口](docs/screenshots/07-model-connect.png)
![粘贴一行 API 密钥](docs/screenshots/07-model-key.png)
![连接后顶部显示 DeepSeek 图标](docs/screenshots/07-model-header.png)

**说明**

- **密钥只存在本机**：写入 `data/settings.json`（整个 `data/` 已在 `.gitignore` 中），不会写进导出工程或 Git。界面只显示 `sk-••••1234` 这样的掩码；点「编辑」可以更换密钥或模型，点「断开连接」会删除保存的密钥并恢复本地模式。
- **需要你自己在模型平台申请的 API Key**：ViralForge 不会读取 DeepSeek Harness 或其他应用的登录凭据，也不包含共享密钥；DeepSeek API 按官方平台规则计费。
- **支持的提供商**：DeepSeek（默认 `deepseek-chat`）、OpenAI（默认 `gpt-4o-mini`）、通义千问（默认 `qwen-plus`）、其他 OpenAI 兼容接口（高级设置里可填 Base URL 与模型名称）。一次接入一个文本模型；切换提供商会替换当前连接。
- **DeepSeek 是纯文本模型**：拆解时会跳过关键帧画面语义理解并在结果里明确提示，不影响 AI 改写文案、生成标题与画面提示词。
- **应用内连接只接管文本模型**：生图、配音、语音识别仍按 `.env` 或本地回退运行（演示画面、Windows 系统语音、本地节拍）。如果 `.env` 里也配置了 `REPLICA_LLM_*`，启动时以它为基线，应用内保存的连接优先；断开后恢复 `.env` 基线。图片 / TTS / ASR 的相关变量仍见下方「高级配置」。

## 使用流程

1. **放入参考视频**：**直接粘贴分享链接 / 整段分享文案**（推荐；无需先保存视频），或拖拽上传本地视频（MP4 / MOV / WebM / MKV），或使用内置原创示例。导入前需确认你拥有或已获授权使用该素材。
   - 可选：在右侧粘贴参考文案（口播 / 字幕）。没有配置 ASR 也能把文案对齐到镜头。
   - 分享链接必须是公开可访问的内容；需要登录、付费或受保护的内容无法解析，请改用你有权使用的本地文件。
2. **等待拆解**：读取元数据 → 切分镜头 → 提取关键帧与主色 → 分析节奏与音频能量 → 识别口播文案（或读取你粘贴的）→ 可选视觉模型理解画面 → 生成蓝图。
3. **查看拆解蓝图**：结构摘要、钩子与节奏洞察、风格标签、主色板、逐镜关键帧与原文案、节奏曲线（点击柱子定位原片）。
4. **（可选）接入模型**：点右上角「本地模式 · 接入模型」→ 连接 DeepSeek → 粘贴一行 API Key → 连接并测试；成功后顶部显示 DeepSeek 图标与「已连接」。详见上一节。
5. **焕新设置**：填写主题 / 产品、目标人群、核心卖点（每行一个）、语气、结尾行动引导；选择「本地模板」或「AI 生成」。
6. **逐镜精修**：在「成片工程」里选中任意节拍——
   - 改角色、时长（后续镜头自动顺延）、大字标题、副标题、口播文案、镜头运动、强调色、画面提示词、导演说明；
   - 在右侧「AI 生成预览」里改提示词、点「生成预览」只更新画面（不改配音与时长）；也可以上传图片替换背景；
   - 「重新生成本镜」会按当前文案重绘背景**并重配口播**；配置了文本模型后支持「AI 改写」；
   - 修改自动保存。**修改口播文案后配音不会自动更新**，面板会提示你点「重新生成本镜」。
7. **渲染预览**：生成 H.264 / AAC 的压平预览 MP4；编辑后按钮会变为「更新预览」。
8. **导出工程**：打包完成后自动下载 zip；详见「导出包里有什么」。

## AI 生成预览与播放控制（v0.4 新增）

在「成片工程」右侧面板顶部，现在有一张 **「AI 生成预览」** 卡片，正好对应你要的“预览框由画面 + 提示词 + 生成键组成”：

![AI 生成预览](docs/screenshots/08-ai-preview.png)

1. **画面**：显示当前这一镜的背景图、来源（本地演示画面 / 上传素材 / 生图模型）和「上传替换」按钮。
2. **提示词**：直接编辑 `visualPrompt`，下方会提示“提示词已改，当前画面还是上一版”。
3. **生成预览**：只重新生成这一镜的画面（配置了生图模型时按当前提示词生成；否则生成新的本地演示画面），不会改配音，也不会改镜头时长；返回后图片立即刷新，并提醒预览成片待更新。
   - 如果 `.env` 配置了 `REPLICA_IMAGE_*`，卡片右上角会显示「AI 生图 · 模型名」，按钮会调用生图接口。
   - 如果没有配置生图模型，卡片显示「本地演示」，按钮仍会生成一张新的本地演示画面，不会卡住流程。
   - **DeepSeek 是文本模型，不能生成图片**；想用真 AI 生图，需要另行配置 OpenAI 兼容的生图接口（见 [docs/PROVIDERS.md](docs/PROVIDERS.md)）。
4. 需要连配音一起重做时，仍用下方的「重新生成本镜」。

播放控制也移到了画面上：**小播放 / 暂停键位于画面底部中央**，两侧保留上一镜 / 下一镜，底边是一条可拖动的**预览进度条**；当前时间和总时长显示在预览区顶部。原来的底部大播放条已移除，给舞台和时间线留出更多空间。

![预览画面底部的播放按钮与进度条](docs/screenshots/09-player-controls.png)

## 直接分享解析（v0.2 新增）

在手机上刷到一条想拆解的公开视频时，不用先下载到相册再传到电脑：

1. 在抖音点「分享 → 复制链接」（会得到一整段带标题、口令和链接的文字）。
2. 回到 ViralForge 首页，把整段文字粘贴到 **「直接分享解析」** 文本框——不用手动挑出网址。
3. 勾选授权确认，点 **「解析分享并拆解」**（下面的大按钮会自动识别：有分享文案就按分享解析，有本地文件就按文件上传）。
4. 工具会自动识别并下载视频，完成后直接进入拆解进度与蓝图；标题默认取作品文案标题，也可在右侧「项目标题」里自定义。

![直接分享解析](docs/screenshots/00-share-import-panel.png)

**支持范围**

- **抖音**：内置解析（`v.douyin.com` 短链接、`www.douyin.com/video/…`、`www.iesdouyin.com/share/video/…`，以及包含它们的整段分享文案）。读取的是公开分享页，不需要 Cookie / 登录；下载的是分享页给出的原始视频流（保留水印，不做去水印）。图文作品暂不支持。
- **其他平台**：先尝试直链下载，再交给 [yt-dlp](https://github.com/yt-dlp/yt-dlp)（B站、YouTube、微博等它支持的站点）。首次使用会尝试从 yt-dlp 官方 GitHub Release 下载对应系统的可执行文件到 `data/bin/`（Windows 约 24MB，网络慢时可能要一两分钟），之后复用缓存；如果自动下载失败，可手动下载 yt-dlp 并通过 `REPLICA_YTDLP_PATH` 指定，或设 `REPLICA_YTDLP_AUTO_DOWNLOAD=off` 禁止自动下载。
- **限制**：仅公开可访问内容；不处理需要登录 / 付费 / DRM / 验证码的内容；平台页面结构变化或地区限制可能导致解析失败，此时会给出明确错误，可改用上传本地文件。长视频（例如几十分钟的教程）可以导入，但后续拆解、渲染会比短视频慢，默认最多拆成 `REPLICA_MAX_BEATS` 个节拍。
- **合规**：请只解析你有权使用的内容；工具不会移除水印或绕过权限。分享链接解析会把对应平台页面作为数据源，使用前请自行确认符合平台条款与当地法律。

## 导出包里有什么

```text
viralforge-<slug>/
├─ README.md                 包内使用说明与权利提示
├─ preview.mp4               当前版本压平预览（H.264 / AAC）
├─ cover.png                 首镜封面帧
├─ project.json              ViralForge 规范工程（可回到工作台继续编辑）
├─ timeline.otio             OpenTimelineIO：画面 / 口播 / BGM 三轨
├─ captions.srt              口播字幕（按文案自动切句）
├─ script.md                 脚本 + 分镜表 + 发布文案
├─ storyboard.md             带背景图的分镜板
├─ shotlist.csv              镜头清单（Excel 可直接打开）
├─ prompts.md                逐镜画面提示词
├─ assets/
│  ├─ beat_01_bg.png         无字背景素材（本地演示 / AI 生图 / 你上传的）
│  ├─ beat_01_voice.wav      口播（若成功生成；模型 TTS 时为 .mp3）
│  ├─ beat_01.mp4            无字分镜片段（无字、无转场，给剪辑软件用）
│  └─ bgm.mp3                本地合成节拍（占位 BGM，可替换）
└─ remotion/
   ├─ package.json / tsconfig.json / EDITING.md
   ├─ src/index.ts · Root.tsx · timeline.ts · Replica.tsx
   └─ public/assets/          Remotion 工程引用的素材副本
```

**编辑 Remotion 工程（推荐）**

```bash
cd viralforge-<slug>/remotion
npm install
npm run studio      # 逐帧预览、实时修改
npm run render      # 输出 out/replica.mp4
```

- 改文案 / 时长 / 动效 / 颜色：编辑 `src/timeline.ts`；改排版与样式：编辑 `src/Replica.tsx`。
- 换素材：替换 `public/assets/` 下同名文件，或改时间线里的路径。
- 配音不会随文案自动更新；替换对应音频，或回工作台重新生成后再次导出。
- 模板固定测试过的 Remotion 版本 `4.0.552`（React 18）。Remotion 有独立的许可条款，商业使用前请阅读其许可；它不属于本仓库 MIT 许可的覆盖范围。

**导入剪辑软件**：`timeline.otio` 包含三条轨道（画面 / 口播 / BGM）。`assets/beat_XX.mp4` 是每镜一个的无字片段，标题、字幕与动效不烘焙在里面——请在剪辑软件里用 `captions.srt` 和你偏好的字体重建字幕样式，或直接用 Remotion 工程。不同 NLE 与版本对 OTIO 的支持程度不同，导入后请检查素材链接。

**关于权利**：工程包**不包含参考视频原片与参考关键帧**。本地合成 BGM 仅为占位音轨，公开或商用前建议替换为已授权音乐。使用了第三方模型时，生成内容同时受对应模型服务条款约束。

## 高级配置：.env 模型（完全可选）

日常接入文本模型请直接用上面的「模型」窗口，不需要编辑 `.env`。这一节面向高级用户：用 `.env` 配置生图 / 配音 / 语音识别，或为文本模型设置启动基线。把配置写到项目根目录 `.env`（可从 `.env.example` 复制），然后重启服务。密钥只在本机使用，不会写进导出包。

| 能力 | 变量 | 默认 / 说明 |
| --- | --- | --- |
| 文本 / 视觉 | `REPLICA_LLM_BASE_URL`、`REPLICA_LLM_API_KEY`、`REPLICA_LLM_MODEL` | OpenAI 兼容的 `/chat/completions`。默认不启用；应用内保存的连接优先于这里。视觉拆解需要多模态模型。 |
| 生图 | `REPLICA_IMAGE_BASE_URL`、`REPLICA_IMAGE_API_KEY`、`REPLICA_IMAGE_MODEL`、`REPLICA_IMAGE_SIZE` | 「AI 生成预览」与整片 AI 焕新使用此配置。默认复用 LLM 地址与密钥，模型 `gpt-image-1`，尺寸 `1024x1536`；设 `REPLICA_IMAGE_MODEL=off` 可显式关闭（此时生成预览会走本地演示画面）。 |
| 配音 TTS | `REPLICA_TTS_BASE_URL`、`REPLICA_TTS_API_KEY`、`REPLICA_TTS_MODEL`、`REPLICA_TTS_VOICE` | 默认复用 LLM 地址与密钥，`tts-1` / `alloy`。失败或关闭时尝试 Windows 系统语音。 |
| 语音识别 ASR | `REPLICA_ASR_BASE_URL`、`REPLICA_ASR_API_KEY`、`REPLICA_ASR_MODEL` | 默认 `whisper-1`。`response_format=verbose_json` 不兼容时自动退回 `json`。 |
| 本地能力 | `REPLICA_LOCAL_TTS=auto\|on\|off`、`REPLICA_LOCAL_TTS_RATE`、`REPLICA_LOCAL_BGM=on\|off`、`REPLICA_BGM_VOLUME` | 系统语音（Windows）与本地合成 BGM，均无需密钥。 |
| 拆解参数 | `REPLICA_SCENE_THRESHOLD`、`REPLICA_MAX_BEATS`、`REPLICA_MIN_SHOT_SEC` | 默认 `0.1`、`10`、`0.8`。画面切换检测较敏感；动作 / 运镜很多的素材可把阈值提高到 `0.2~0.3`。 |
| 分享解析 | `REPLICA_YTDLP_PATH`、`REPLICA_YTDLP_AUTO_DOWNLOAD`、`REPLICA_YTDLP_DOWNLOAD_URL`、`REPLICA_SHARE_MAX_HEIGHT` | 抖音无需任何配置；其他平台用 yt-dlp。可指定已有可执行文件、关闭自动下载、替换下载地址；`REPLICA_SHARE_MAX_HEIGHT` 默认 `1080`（通用平台优先不超过该高度的 MP4）。 |
| 服务 | `PORT`、`HOST`、`REPLICA_DATA_DIR`、`REPLICA_MAX_UPLOAD_MB` | 默认 `8787`、`127.0.0.1`、`./data`、`200`。 |

细节（包括只支持文本的网关如何回退、本地网关示例）见 [docs/PROVIDERS.md](docs/PROVIDERS.md)。

## 已验证什么

这个仓库在发布前实际跑过以下验证（2026-12）：

- **单元测试 + 端到端管线测试**：`pnpm test` 全部通过（19 项：单元、分享解析、模型设置、端到端管线）。管线测试在约 26 秒内完成“示例视频 → 拆解 7 镜 → 本地焕新 → 仅画面预览 → 单镜重生成 → 预览渲染 → 工程导出 zip”，并验证仅画面预览不改配音 / 时长，检查 zip 内文件与 OTIO 结构。
- **导出的 Remotion 工程可安装、可类型检查、可渲染**：解压导出的工程后 `pnpm install`、`pnpm exec tsc --noEmit` 通过；用 Remotion `4.0.552` + 本机 Chrome 执行 `remotion render`，产出 `out/replica.mp4`（27.819s、6.8MB）。渲染帧见下：

  ![Remotion 渲染帧](docs/screenshots/remotion-render-frame.png)

- **OTIO 时间线可被读取**：生成的 `timeline.otio` 被 OpenTimelineIO Python `0.18.1` 成功加载，3 条轨道、总时长 834 帧 @30fps（27.8s），与预览一致。
- **真实分享文案直读**：用从抖音「复制链接」得到的整段分享文案（53 分钟公开视频）实测，内置解析器从文字中提取 `v.douyin.com` 链接、读取公开分享页并下载原始 MP4（205MB），并在约 67 秒内完成 10 个节拍的拆解，无需先保存视频，也无需 Cookie。
- **通用平台解析**：用 B站 视频链接通过 yt-dlp 路径实测解析并下载 MP4（21.5MB）成功。yt-dlp 自动下载管理器已实现（官方 GitHub Release + curl/fetch 回退），但本验证环境到 GitHub 的连接不稳定，未完成整包下载验证，因此保留 `REPLICA_YTDLP_PATH` 手动指定路径。
- **浏览器完整流程**：用 Playwright + 本机 Chrome 实际点击跑通 `示例 → 拆解 → 焕新弹窗 → 本地生成 → 改标题 → 改时长并验证自动顺延 → 播放 / 暂停 → 拖动预览进度条定位 → 重新生成本镜 → 仅画面生成预览 → 渲染预览 → 导出并下载 zip`，全过程无控制台错误。截图在 [docs/screenshots](docs/screenshots)。
- **一步接入模型（本地模拟网关）**：用 Playwright + 本机 Chrome 实际点击跑通「接入模型 → 连接 DeepSeek → 粘贴密钥 → 连接并测试 → 顶部显示 DeepSeek 鲸鱼图标与已连接 → 编辑 → 断开」；同时验证空密钥被拦截、错误密钥（HTTP 401）给出内联错误且不保存、密钥只以掩码返回，并确认 `data/settings.json` 不能通过 `/media` 读取（404）。测试使用本地模拟的 `/v1/models` 与 `/v1/chat/completions` 服务，未访问真实厂商端点。
- **连接可跨重启保留**：保存连接后重启后端，`/api/settings/models` 仍返回已连接，`/api/health` 显示文本模型启用；断开后 `data/settings.json` 被删除并恢复本地模式。
- **AI 生成预览（本地演示 + 本地模拟生图）**：用 Playwright + 本机 Chrome 在隔离的示例工程里实际点击跑通「修改提示词 → 保存 → 提示词过期提示 → 生成预览 → 新画面刷新 → 上传替换 → 播放 / 暂停 → 拖动进度条定位」。分别验证了未配置生图模型时生成新的本地演示画面，以及用本地模拟生图接口时卡片显示「AI 生图 · mock-image-model」、空提示词会禁用生成并说明原因；两次生成都只改变画面，配音与时间线不变，浏览器无报错。
- **Windows 一键启动（空白环境实测）**：把源文件复制到一个没有 `node_modules`、没有 `data`、没有前端构建产物、没有 Node.js 的临时文件夹，运行 `start-viralforge.bat` 的 PowerShell 启动器：自动下载 Node.js 24.22.3 便携版、安装依赖（163 个包，约 31 秒，ffmpeg 走国内镜像）、构建前端、启动服务并返回健康检查通过（`ffmpeg=true`）；在该干净副本中 `npm test` 的 19 项测试全部通过，再次双击时能识别已在运行的服务并直接复用。测试副本已清理，不会修改系统 Node.js。
- **未用真实密钥实测模型端点**：OpenAI 兼容的 LLM / 生图 / TTS / ASR 适配器按接口规范实现，具备错误回退；一步接入已用本地模拟网关验证，但本仓库没有 API Key，因此未对真实 DeepSeek / OpenAI / 通义千问端点做联网实测。DeepSeek 预设使用其 OpenAI 兼容接口（`https://api.deepseek.com/v1`、`deepseek-chat`）；粘贴自己的 Key 后，「连接并测试」会先请求 `/models`，必要时回退一次最小 `/chat/completions`。欢迎在 issue 反馈具体网关的兼容性。
- **未在具体剪辑软件内实测 OTIO 导入**：只验证了 OTIO 核心库读取。不同 NLE 对 OTIO 的导入支持与限制请以实际软件为准。

## 架构一览

```mermaid
flowchart LR
  A[参考视频 / 分享链接 / 直链] --> B[ingest<br/>分享解析 · 下载 · ffprobe]
  B --> C[analysis<br/>镜头切分 · 关键帧 · 主色 · 能量 · 口播 · 视觉]
  C --> D[(复刻蓝图<br/>reference beats)]
  E[你的 Brief] --> F[remix<br/>本地模板 / AI 文案 · 画面 · 配音 · BGM]
  D --> F
  F --> G[(工程 project.json<br/>remix beats + assets)]
  G --> H[render<br/>Canvas 预览帧 + ffmpeg 合成 MP4]
  G --> I[export<br/>Remotion · OTIO · SRT · MD · CSV · zip]
```

- **后端**：Node + Express + TypeScript（tsx），`server/`。
- **前端**：React 19 + Vite，`app/`；纯 CSS 设计系统，无 UI 框架。
- **媒体**：`ffmpeg-static` / `ffprobe-static`、`@napi-rs/canvas`、原生 TTS（SAPI）与一个无依赖的本地节拍合成器。
- **存储**：`data/projects/<id>/project.json` + 素材；`data/exports/<id>/*.zip`；应用内模型连接存于 `data/settings.json`（本地明文，POSIX 权限 0600，不进入 Git 与导出包）。
- **共享模型**：`shared/types.ts`、`shared/meta.ts`、`shared/links.ts`、`shared/models.ts`（提供商预设与图标目录）。

更详细的数据流、模块表、API 与扩展点见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；工程 JSON 字段说明见 [docs/PROJECT_FORMAT.md](docs/PROJECT_FORMAT.md)。

### 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 同时启动 API（热重载）与 Vite 前端（5173，代理 `/api`、`/media`） |
| `pnpm build` / `pnpm start` | 构建前端；在 8787 单端口运行生产版 |
| `pnpm typecheck` | 服务端 + 前端 TypeScript 检查 |
| `pnpm test` | 单元测试 + 完整管线测试 |
| `pnpm demo` | 命令行端到端示例，生成工程与 zip |
| `pnpm sample` | 重新生成内置示例视频与封面（原创合成素材） |
| 双击 `start-viralforge.bat`（Windows） | 给好友的一键启动脚本；首次自动准备便携 Node.js、安装依赖、构建并启动 |
| `pnpm ui:shots` / `pnpm ui:share-shot` / `pnpm ui:e2e` | 对运行中的服务做截图巡检 / 生成分享解析入口截图 / 完整浏览器 E2E（需要本机 Chrome，可选装 Playwright 浏览器） |

## 已知限制与路线图

这是一个可以完整跑通的 **v0.4 MVP**，有意的取舍：

- 分享解析只支持公开可访问的内容：需要登录、付费或受保护的内容无法解析；抖音图文作品暂不支持；其他平台依赖 yt-dlp 的支持范围，首次使用需联网下载解析组件。平台页面改版也可能导致解析暂时失效，这时仍可上传本地文件。长视频可导入但拆解 / 渲染较慢。
- 画面以“每镜一张图 + 缓推 / 缓拉 / 横摇动效”为主；没有视频生成模型、转场库、复杂特效、口型同步或换脸。
- 本地拆解是启发式的：镜头角色来自位置与叙事顺序，画面语义与屏显文字需要视觉模型才能解析；没有 OCR。
- 文案模板针对中文短视频优化，英文等语言建议使用 AI 模式（本地模板仍会生成中文提示）。
- 应用内「模型」窗口当前只接管文本 / 视觉 LLM；生图、TTS、ASR 仍需在 `.env` 配置（未配置时走本地回退）。「AI 生成预览」在未配置 `REPLICA_IMAGE_*` 时只会生成新的本地演示画面。真实厂商端点的兼容性尚未做矩阵实测。
- 本地 BGM 是代码合成的占位节拍，不是可商用的音乐库。
- 前端以桌面浏览器为主；移动端可浏览，但未针对触屏精修。
- 没有内置多用户 / 权限 / 云端存储；设计为单机本地工作室。

路线图：

- [ ] 剪映 / CapCut 草稿、FCPXML / Premiere 预设导出
- [ ] 接入更多视频生成 / 音乐生成提供商（可插拔 provider 接口）
- [ ] OCR 提取参考片屏显字幕；更好的镜头检测（直方图 + 人脸 / 主体感知）
- [ ] 转场、贴纸、逐字字幕动画与模板系统
- [ ] 工程 zip 重新导入（目前 `project.json` 可在本机工作台继续打开）
- [ ] 批量项目、A/B 多版本、团队协作与审阅
- [ ] Docker 一键部署、模型供应商兼容性测试矩阵

## 权利、伦理与合规

- 只处理你拥有或已获授权使用的素材。上传前必须勾选授权确认；工具也会在导出包中刻意排除参考视频与关键帧。
- **结构可以学习，表达必须原创**。不要用本工具复制他人受版权保护的画面、口播、音乐或声音；不要冒充他人、制造虚假信息、规避水印或平台访问控制。
- 接入第三方模型时，请遵守该模型的服务条款与内容政策。公开传播 AI 生成内容前，请遵守所在地区关于 AI 生成合成内容标识、广告与平台规则的适用要求。
- 本地合成 BGM 仅作为占位音轨；正式发布前请替换为已获授权的音乐。Remotion 等第三方依赖遵循各自许可。

## 贡献

欢迎 issue、provider 适配、导出器与模板贡献。先读 [CONTRIBUTING.md](CONTRIBUTING.md)；提交前请跑 `pnpm typecheck && pnpm test && pnpm build`。所有贡献默认以 MIT 许可发布；请勿提交受版权保护的视频素材、密钥或侵权样本。

## License

[MIT](LICENSE) © 2026 ViralForge contributors
