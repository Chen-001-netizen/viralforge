# Contributing to ViralForge

感谢你愿意一起把这个工具做得更好。ViralForge 还很早期，欢迎 bug 报告、模型网关适配、导出器、模板与文档改进。

## 开发环境

- Node.js ≥ 22.12（验证环境：Node 24）
- pnpm（仓库锁定 `pnpm@11.28.5`）或 npm
- ffmpeg 由 `ffmpeg-static` 提供，无需单独安装
- 想要跑浏览器 E2E：本机安装 Chrome；Playwright 仅使用 `playwright-core`，不下载浏览器

```bash
pnpm install
pnpm dev           # API :8787 + Vite :5173
pnpm typecheck
pnpm test
pnpm build
```

如果 pnpm 阻止了安装脚本：`pnpm approve-builds --all && pnpm rebuild esbuild ffmpeg-static`。

## 项目原则

- **只学结构，不搬内容**：不添加绕过水印、抓取受保护平台内容、克隆真人声音 / 肖像的功能；导出包不包含参考视频与关键帧。
- **本地优先**：没有 API Key 时仍能跑通全流程；新能力应有明确的降级路径，并在 UI 或 `warnings` 里说明。
- **模型可插拔**：不要在业务代码里绑定某一家厂商；统一走 `server/providers.ts` 或新增独立 provider 模块。
- **工程可编辑**：不要用“压平视频”替代可编辑产物；新增导出格式也必须保留可修改的文本 / 时间线 / 代码。
- **少而稳定的依赖**：新增运行时依赖前请先开 issue 讨论。

## 代码地图

见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。常见入口：

| 想改什么 | 位置 |
| --- | --- |
| 共享类型 / 角色 / 步骤 | `shared/types.ts`、`shared/meta.ts` |
| 拆解算法 | `server/analysis.ts`、`server/ffmpeg.ts` |
| 文案模板 / AI 提示词 / 画面与配音流水线 | `server/remix.ts` |
| Canvas 演示画面与预览排版 | `server/media.ts` |
| 模型接入 | `server/providers.ts`、`server/config.ts` |
| Remotion 模板 | `server/templates/remotion/` + `server/exporters/remotion.ts` |
| OTIO / 文档导出 | `server/exporters/otio.ts`、`server/exporters/docs.ts` |
| 前端界面 | `app/src/components/`、`app/src/styles-*.css` |

## 约定

- 服务端是 ESM + tsx，直接运行 `.ts`：相对导入请带 `.ts` 扩展名；只导入类型时用 `import type`。
- 共享类型改动后，请同时跑服务端与前端 TypeScript 检查。
- 前端不引入 UI 组件库，沿用 `app/src/styles.css` 里的设计变量、`panel` / `btn` / `field` 等类与 lucide-react 图标；新样式按主题放进对应的 `styles-*.css`。
- 面向用户的错误与进度文案用简体中文，保持具体、可操作；日志可以是英文。
- 时间线始终连续；涉及时长 / 顺序的修改请调用或遵循 `reflow` / `reflowWithVoiceFit`。
- 不要提交 `.env`、API Key、`data/`、个人视频或受版权保护的素材。示例素材必须可复现地由 `scripts/make-sample.ts` 合成。

## 加东西的常见姿势

### 新的模型提供商

1. 先看 `server/providers.ts` 的四个函数签名：`chatJSON`、`generateImage`、`synthesizeRemote`、`transcribeAudio`。
2. 优先保持“OpenAI 兼容”兼容层；如果厂商协议差异大，新增模块并在这些函数中按配置分发。
3. 所有失败都要抛出带 HTTP 状态 / 简短原因的错误；流水线会回退并写入 `warnings`。
4. 在 `docs/PROVIDERS.md` 记录配置方式，并尽量补一个最小 mock 测试（不要提交真实 Key）。

### 新的导出格式

1. 在 `server/exporters/` 新建纯函数模块，输入 `Project` 与输出尺寸等参数。
2. 在 `server/export.ts` 的 `runExport` 中写入 bundle，并把格式名称加入 `EXPORT_FORMATS`。
3. 如果有素材重命名，放到 `server/exporters/naming.ts` 并同步 `docs/PROJECT_FORMAT.md` 与 `tests/pipeline.test.ts`。
4. 导出包中不要出现参考视频、关键帧或临时文件。

### 新的叙事角色

同步修改：`shared/types.ts`（`BeatRole`）→ `shared/meta.ts`（`ROLE_META`）→ `server/analysis.ts`（`guessRoles`）→ `server/remix.ts`（本地模板与 `roleVisual`）→ 相关测试。

### 新画面风格

`server/media.ts` 的 `generateDemoCard` / `renderPreviewFrame` 与 `server/templates/remotion/src/Replica.tsx` 应保持视觉一致；修改后重新生成示例（`pnpm sample`）并更新截图。

## 测试与验证

提交 PR 前至少运行：

```bash
pnpm typecheck
pnpm test
pnpm build
```

可选但推荐：

```bash
pnpm start &                 # 或 pnpm dev（E2E 默认访问 8787，需先 build 或改 VF_URL）
pnpm ui:shots                # 首页 / 编辑器 / 蓝图 / 弹窗截图，写至 docs/screenshots/
pnpm ui:e2e                  # 完整浏览器流程（示例 → 生成 → 编辑 → 重生成 → 渲染 → 导出下载）
```

`ui-e2e` 会创建一个新的示例工程并调用真实 TTS（若可用），耗时约 1–2 分钟。测试全部通过不代表可以跳过对真实模型 / NLE 的兼容性说明；如果你的 PR 涉及这些路径，请在描述里写清测试环境与结果。

## Pull Request

- 标题简洁说明改了什么；描述里写动机、实现要点、验证方式与已知限制。
- UI 改动请附截图或录屏；导出格式改动请附样例片段。
- 保持 PR 聚焦；大改动尽量拆成可独立审阅的步骤。
- 新文件默认采用 MIT 许可（与仓库一致）；第三方代码请注明来源与许可。

## 行为准则

友善、具体、对事不对人。我们不会接受用于冒充、欺骗、侵权或规避平台安全机制的贡献。

## License

提交贡献即表示你同意以 [MIT License](LICENSE) 发布你的贡献。
