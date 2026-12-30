# 架构说明

## 设计原则

1. **工程是唯一事实来源**：所有编辑都落在 `data/projects/<id>/project.json`；预览、OTIO、Remotion 与文档都是从它派生出来的产物。
2. **本地优先、模型可插拔**：不配置任何模型也能跑通；外部能力集中在 `server/providers.ts`。
3. **只学结构，不搬内容**：导出包明确排除参考视频与关键帧；默认导出的是新生成的 / 用户上传的素材。
4. **只依赖少量通用组件**：Express、React、ffmpeg、Canvas、adm-zip；没有数据库与消息队列，方便本地运行与二次开发。

## 目录结构

```text
shared/               前后端共享类型、常量与目录（项目 schema、角色、步骤、links.ts、models.ts）
server/
  index.ts            Express 路由与静态资源
  config.ts           环境变量与能力开关
  settings.ts         应用内模型连接：验证、保存到 data/settings.json、运行时覆盖 LLM、断开恢复基线
  store.ts            工程 JSON 持久化（原子写入）、ID 校验
  ingest.ts           上传 / 示例 / 直链下载 → 创建工程（含 SSRF 防护）
  share.ts            分享文案 → 提取链接 → 直链 / 抖音 / 通用平台解析
  douyin.ts           内置抖音公开分享页解析（_ROUTER_DATA，无水印移除）
  ytdlp.ts            yt-dlp 定位 / 懒下载 / 通用平台下载与元数据
  analysis.ts         参考视频拆解：切点 → 边界 → 关键帧/主色 → 能量 → 文案 → 视觉模型
  remix.ts            脚本生成（本地模板 / AI）、画面、配音、BGM、单镜重生成
  render.ts           压平预览 MP4、无字分镜片段
  export.ts           打包编排：素材、文档、Remotion、OTIO、zip
  exporters/          remotion.ts · otio.ts · docs.ts · naming.ts
  templates/remotion/ 导出工程源码模板（Replica.tsx / Root.tsx / package.json …）
  media.ts            Canvas 演示背景、预览帧排版、图片分析、LLM 缩略图
  ffmpeg.ts           ffprobe/ffmpeg 封装：镜头检测、关键帧、PCM 能量、合成、循环片段
  bgm.ts              无依赖的本地节拍合成器（WAV → MP3）
  ttsLocal.ts         Windows SAPI 探测与合成（调用 tts-local/*.ps1）
  providers.ts        OpenAI 兼容的 chat / images / audio.speech / transcriptions
  jobs.ts             内存任务表（单镜重生成进度）
app/                  React 19 + Vite 前端（首页、蓝图、编辑器、弹窗）
scripts/              make-sample.ts · demo.ts · ui-shot.ts · ui-share-shot.ts · ui-flow.ts · windows-launch.ps1
tests/                units.test.ts · share.test.ts · models.test.ts · pipeline.test.ts
samples/              原创合成示例视频、口播文本、时间元数据
```

## 数据流

```text
上传 / 分享链接 / 直链 / 示例
      │  ffprobe 元数据、授权确认
      ▼
Project(analysis=pending) ──► runAnalysis()
      │  镜头检测(ffmpeg scene) → 合并/截断为 1..maxBeats 镜
      │  关键帧(720w JPEG) → 主色/亮度/饱和度
      │  PCM RMS（每镜能量）→ 节奏分类
      │  口播：粘贴文本 / ASR / 示例脚本 → 对齐到镜头
      │  可选：视觉 LLM 读写 JSON（角色、描述、屏显文字、风格标签）
      ▼
reference.beats（复刻蓝图）
      │  选择本地 / AI 模式 + Brief
      │  LLM 来源：data/settings.json（应用内连接，优先）→ .env 基线 → 本地模板
      ▼
runRemix()
      │  script：localScript 或 aiScript（AI 失败回退本地）
      │  每镜：背景素材（AI 生图 / demo 卡片） → beat.asset
      │  每镜：配音（模型 TTS → 系统语音） → beat.voice，并适配时长
      │  BGM：本地节拍 → remix.bgm
      │  reflowWithVoiceFit：仅在配音需要时轻微延长镜头，保持时间线连续
      ▼
remix.beats（可编辑工程） ──► PATCH（标题、顺序、文案、时长、角色、动效、强调色）
      │
      ├── runRender()：Canvas 合成每镜预览帧 → ffmpeg concat + 混音 → render/preview.mp4
      └── runExport()：确保最新预览 → 无字分镜片段 → 复制素材 → 文档 → Remotion → OTIO → zip
```

## 时间线与“新鲜度”

- 每镜的 `startSec` / `endSec` 始终连续，从 0 开始；改时长时由 `PATCH`（以及前端）重新顺延。
- `remix.updatedAt` 在每次内容 / 素材 / 配音 / 顺序变化时更新。
- `render.sourceVersion` 记录渲染时的 `remix.updatedAt`；不等即表示预览过期。
- `exportState.sourceVersion` 同理。导出开始时若预览过期会先重渲染，保证包内 `preview.mp4` 与当前工程一致。
- 口播文案修改后，`voice.forText` 与 `beat.narration` 不一致，前端会显示“配音仍是旧版本”；点击“重新生成本镜”后同步。

## 预览分层

| 产物 | 文字 | 画面 | 用途 |
| --- | --- | --- | --- |
| 前端预览播放器 | HTML/CSS，实时 | 背景图 + CSS 动画 | 编辑时即时查看 |
| `preview.mp4` | Canvas 烘焙 | 背景图 + 压平帧 | 快速分享 / 校验 |
| `assets/beat_XX.mp4` | 无字 | 背景静帧循环 | OTIO / 剪辑软件素材 |
| Remotion 工程 | React 组件，可逐帧改 | `<Img>` + 缩放 / 位移 | 最终可编辑工程 |

## API 摘要

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 版本、各模型能力状态、限额、示例是否可用、可选仓库链接 |
| GET | `/api/settings/models` | 当前文本模型连接状态；密钥只返回掩码，不返回完整值 |
| PUT | `/api/settings/models` | 接收 `providerId`、`apiKey`（一行）、可选 `baseUrl` / `model`；先验证再保存到 `data/settings.json`，立即应用到运行时 LLM |
| DELETE | `/api/settings/models` | 删除本机保存的连接，恢复 `.env` 的 LLM 基线；不影响生图 / TTS / ASR |
| GET | `/api/projects` | 工程摘要列表 |
| POST | `/api/projects` | `multipart/form-data`：`video`、`title`、`referenceText`、`rights` |
| POST | `/api/projects/sample` | 使用内置示例创建工程并开始拆解 |
| POST | `/api/projects/from-url` | 接收 `shareText`（整段分享文案）或 `url`：提取链接，直链下载 / 抖音内置解析 / yt-dlp 通用解析，然后创建工程 |
| GET / DELETE | `/api/projects/:id` | 读取 / 删除工程 |
| PATCH | `/api/projects/:id` | 标题、`order`、`beats`（文案 / 角色 / 时长 / 动效 / 强调色等） |
| POST | `/api/projects/:id/analyze` | 拆解失败后重试（未生成成片时） |
| POST | `/api/projects/:id/remix` | `{ brief, mode: auto\|local\|ai }`，异步启动焕新 |
| POST | `/api/projects/:id/beats/:beatId/regenerate` | `{ rewriteCopy?, instruction? }`，返回 `jobId`；重绘本镜并重配口播 |
| POST | `/api/projects/:id/beats/:beatId/generate-preview` | 返回 `jobId`；只按当前 `visualPrompt` 重绘本镜画面，不改文案 / 配音 / 时长；未配置生图时生成新的本地演示画面 |
| GET | `/api/jobs/:id` | 单镜重生成 / 仅画面预览任务进度 |
| POST | `/api/projects/:id/upload-asset` | `multipart/form-data`：`image` + `beatId`，替换该镜背景 |
| POST | `/api/projects/:id/render` | 异步渲染预览；进度写入 `project.render` |
| POST | `/api/projects/:id/export` | 异步打包；进度写入 `project.exportState` |
| GET | `/api/projects/:id/export/download` | 下载最新 `.zip` |
| GET | `/media/projects/...` | 只读取 `data/projects/` 下的工程素材（屏蔽 `project.json`、临时文件与脚本；模型密钥、导出包、临时下载等不在挂载范围内） |

长时间任务（拆解、焕新、渲染、导出）为**后台异步执行**，状态落在工程文件里，前端以约 750ms 轮询；单镜重生成 / 仅画面预览使用内存任务表 `jobs`（同一工程同一时刻只允许一个单镜任务）。关闭页面不会中断后台任务。

## 安全与隐私

- 数据默认只写入 `REPLICA_DATA_DIR`（`./data`）；`HOST` 默认 `127.0.0.1`，不会主动暴露到局域网。
- 直链下载只允许 http/https，逐跳校验重定向目标，解析 DNS 后拒绝私网 / 回环 / 链路本地地址，限制大小与超时。
- 分享链接解析同样先做私网地址拦截。抖音解析只访问公开分享页并下载页面中提供的视频地址（保留水印）；页面与接口 URL 仅来自用户粘贴的链接和分享页自身数据。通用平台交由 yt-dlp 处理，其行为与站点覆盖范围随 yt-dlp 版本变化。
- 通用平台首次使用会把 yt-dlp 官方 Release 的可执行文件下载到 `data/bin/` 并执行；可用 `REPLICA_YTDLP_PATH` 指定本地文件、`REPLICA_YTDLP_AUTO_DOWNLOAD=off` 禁止自动下载。
- `PATCH` 与上传均校验字段白名单与长度；文件路径解析限制在工程目录内；不会在 `media` 下暴露工程 JSON 与临时文件。
- `/media` 只挂载 `data/projects/`；`data/settings.json`、导出包、临时下载与 yt-dlp 二进制位于挂载目录之外，不能通过静态路由读取。工程 JSON、临时文件与脚本会被拒绝（404）。
- 项目只有单机单人模型，**没有登录鉴权**；不要把 `HOST` 改为公网地址直接暴露。
- 应用内模型连接存于 `data/settings.json`（本地明文，POSIX 写入权限 `0600`，位于已忽略的 `data/` 下）；API 只返回密钥掩码，密钥不进入导出包。`PUT /api/settings/models` 会校验提供商与 Base URL 协议，并在保存前请求该 API 做连接测试；Base URL 由本机用户填写，因此该接口不应暴露到公网。
- 启动时先读取 `.env` 得到基线配置，再用 `data/settings.json` 覆盖 LLM（若文件无效则忽略并告警）。断开连接删除该文件并恢复基线；生图 / TTS / ASR 不随之变化。
- 只有配置了模型并选择 AI 模式 / 视觉拆解 / ASR / 点击「生成预览」时，才会把关键帧缩略图、脚本文本、画面提示词或音频发送到对应端点。本地模板模式本身不发起模型请求；未配置生图模型时「生成预览」只在本地生成演示画面。
- 导出包不复制参考视频、关键帧与参考音轨。

## 扩展点

- **新模型提供商**：在 `shared/models.ts` 增加预设与（如有）`app/public/provider-icons/` 图标；协议适配改 `server/providers.ts`（或按需拆分为多个模块）；保持 `chatJSON` / `generateImage` / `synthesizeRemote` / `transcribeAudio` 的签名，业务层无需改动。应用内「模型」窗口会按 `MODEL_PROVIDER_ORDER` 自动列出预设。
- **新导出器**：在 `server/exporters/` 添加生成函数，并在 `server/export.ts` 写入 bundle 与格式列表；注意 `project.json` 仍为唯一事实来源。
- **新画面风格**：修改 `server/media.ts` 的 `generateDemoCard` / `renderPreviewFrame`，并同步 `server/templates/remotion/src/Replica.tsx` 使预览与可编辑工程一致。
- **新叙事角色**：在 `shared/types.ts` 的 `BeatRole`、`shared/meta.ts` 的 `ROLE_META`、`server/analysis.ts` 的 `guessRoles` 与 `server/remix.ts` 的模板分支中同步扩展。
- **剪映草稿 / FCPXML**：建议作为 `exporters/` 的新模块，以无字分镜片段 + SRT + 元数据为输入。

## 测试

- `tests/units.test.ts`：角色推断、镜头边界、文本映射、Brief 校验、模板原创性、配音时长回填、SRT、OTIO 结构、文档 / slug。
- `tests/share.test.ts`：分享文案中提取链接、URL 分类、抖音 `_ROUTER_DATA` 解析容错。
- `tests/models.test.ts`：提供商预设默认值、图标资源存在、提供商推断 / 视觉能力 / 密钥掩码，以及连接前的本地输入校验（不联网）。
- `tests/pipeline.test.ts`：在隔离的 `data/test-*` 目录中端到端跑示例，校验 7 镜拆解、无抄袭的本地文案、素材文件、仅画面预览不改变配音 / 时长、单镜重生成、预览时长与音轨、zip 内容、OTIO 与 Remotion 时间线、参考素材未进入导出包。没有 TTS 的系统会自动走静音路径并断言相应警告。

## 已知技术债

- 前端轮询而非 SSE / WebSocket；本地工具场景足够，但任务很多时可以升级。
- 单进程内存任务表与工程缓存；不支持多实例并发写同一工程。
- 场景阈值是全局的；后续可以加入自适应阈值与基于内容能量的切点评估。
- 未实现 OTIO 重新导入 / 工程 zip 重新导入。
