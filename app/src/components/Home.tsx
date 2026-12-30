import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Captions,
  Check,
  Clock3,
  Code,
  FileText,
  Film,
  Layers,
  Link2,
  LoaderCircle,
  Play,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Wand2,
  X,
} from "lucide-react";
import type { HealthInfo, ProjectSummary } from "../../../shared/types.ts";
import { ROLE_META, aspectLabel, formatBytes, formatDuration } from "../../../shared/meta.ts";
import { extractShareUrl, linkPreview } from "../../../shared/links.ts";
import { api, errorMessage, mediaUrl } from "../api";
import { Brand, BrandMark } from "./Brand";
import { ProviderIcon } from "./ProviderIcon";
import { Spinner, cx } from "./ui";

export interface HomeProps {
  health: HealthInfo | null;
  projects: ProjectSummary[];
  onOpenProject: (id: string) => void;
  onCreated: (id: string) => void;
  onShowProviders: () => void;
  onDeleteProject: (id: string) => void;
  refreshProjects: () => void;
  notify: (text: string, tone?: "ok" | "error" | "info") => void;
}

const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi"];

function summaryStatus(p: ProjectSummary): { label: string; tone: "ok" | "work" | "idle" | "error" } {
  if (p.analysisStatus === "failed") return { label: "拆解失败", tone: "error" };
  if (p.analysisStatus === "pending" || p.analysisStatus === "running") return { label: "拆解中", tone: "work" };
  if (p.remixStatus === "done") return { label: "已成片", tone: "ok" };
  if (p.remixStatus === "running") return { label: "生成中", tone: "work" };
  if (p.remixStatus === "failed") return { label: "生成失败", tone: "error" };
  return { label: "待焕新", tone: "idle" };
}

const ART_BARS = [
  { role: "hook", h: 60 },
  { role: "context", h: 78 },
  { role: "problem", h: 88 },
  { role: "point", h: 66 },
  { role: "twist", h: 94 },
  { role: "proof", h: 56 },
  { role: "cta", h: 42 },
] as const;

export function Home({ health, projects, onOpenProject, onCreated, onShowProviders, onDeleteProject, refreshProjects, notify }: HomeProps) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [title, setTitle] = useState("");
  const [referenceText, setReferenceText] = useState("");
  const [rights, setRights] = useState(false);
  const [shareText, setShareText] = useState("");
  const [busy, setBusy] = useState<"file" | "url" | "sample" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const maxMb = health?.limits.maxUploadMb ?? 200;
  const llmReady = Boolean(health?.providers.llm.enabled);
  const detectedUrl = extractShareUrl(shareText);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 9000);
    return () => clearTimeout(timer);
  }, [error]);

  const pickFile = (candidate: File | undefined | null) => {
    if (!candidate) return;
    const lower = candidate.name.toLowerCase();
    const isVideo = candidate.type.startsWith("video/") || VIDEO_EXTS.some((ext) => lower.endsWith(ext));
    if (!isVideo) {
      setError("只支持视频文件（MP4 / MOV / WebM / MKV）");
      return;
    }
    if (candidate.size > maxMb * 1024 * 1024) {
      setError(`视频超过 ${maxMb}MB 上限，请压缩后再上传，或调整 REPLICA_MAX_UPLOAD_MB。`);
      return;
    }
    setFile(candidate);
    setError(null);
    if (!title.trim()) {
      setTitle(candidate.name.replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, 80));
    }
  };

  const requireRights = (): boolean => {
    if (rights) return true;
    setError("请先勾选授权确认：你拥有或已获授权使用这条参考视频。");
    return false;
  };

  const submitShare = async () => {
    if (busy) return;
    if (!shareText.trim()) {
      setError("请先粘贴分享链接或整段分享文案（例如抖音「复制链接」得到的文字）。");
      return;
    }
    if (!detectedUrl) {
      setError("没有在分享文案里找到链接。请复制完整的分享链接 / 分享文案（其中应包含 https:// 开头的链接）后再试。");
      return;
    }
    if (!requireRights()) return;
    setBusy("url");
    setError(null);
    try {
      const res = await api.createFromUrl({ shareText: shareText.trim(), title, referenceText, rights });
      onCreated(res.projectId);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  const submitPrimary = async () => {
    if (busy) return;
    if (file) {
      if (!requireRights()) return;
      setBusy("file");
      setError(null);
      try {
        const res = await api.createFromFile(file, { title, referenceText, rights });
        onCreated(res.projectId);
      } catch (err) {
        setError(errorMessage(err));
        setBusy(null);
      }
      return;
    }
    if (shareText.trim()) {
      await submitShare();
      return;
    }
    setError("先选择一个参考视频、粘贴分享链接 / 分享文案，或点下方「用示例视频试试」。");
  };

  const useSample = async () => {
    if (busy) return;
    setBusy("sample");
    setError(null);
    try {
      const res = await api.createSample();
      onCreated(res.projectId);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <div className="home" id="top">
      <header className="home-nav">
        <Brand />
        <nav className="nav-links" aria-label="主导航">
          <a href="#how">工作流</a>
          <a href="#exports">导出工程</a>
          {projects.length > 0 && <a href="#recent">最近工程</a>}
          <button type="button" onClick={onShowProviders}>
            模型
          </button>
        </nav>
        <div className="nav-right">
          <button
            type="button"
            className={cx("conn-pill", llmReady && "connected")}
            onClick={onShowProviders}
            title={llmReady ? "查看或管理已连接的模型" : "接入模型提供商"}
          >
            {llmReady ? <ProviderIcon providerId={health?.providers.llm.providerId} size={16} /> : <span className="conn-dot" />}
            {health
              ? llmReady
                ? `${health.providers.llm.label ?? "模型"} 已连接 · ${health.providers.llm.model}`
                : "本地模式 · 接入模型"
              : "检测环境中…"}
          </button>
          {health?.repoUrl ? (
            <a className="btn btn-ghost btn-sm nav-github" href={health.repoUrl} target="_blank" rel="noreferrer">
              <ArrowUpRight size={14} /> GitHub
            </a>
          ) : null}
        </div>
      </header>

      <main>
        {/* ------------------------------ Hero ------------------------------ */}
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-dot" /> OPEN SOURCE · AI VIDEO REMIX STUDIO
            </div>
            <h1 className="hero-title">
              爆款不必复制，
              <br />
              <span className="hero-highlight">
                拆开它，再重写。
                <svg className="hero-scribble" viewBox="0 0 300 18" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M4 12 C 60 3, 120 16, 176 8 S 264 6, 296 10" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
                </svg>
              </span>
            </h1>
            <p className="hero-lead">
              把一条参考视频拆成节奏蓝图，换成你的主题、卖点与素材——一键导出可以继续编辑的工程，而不是一条改不动的成片。
            </p>
            <div className="hero-pills">
              <span>
                <Check size={13} /> 只学结构，不搬内容
              </span>
              <span>
                <Check size={13} /> 本地优先，数据留在本机
              </span>
              <span>
                <Check size={13} /> MIT 开源，模型可插拔
              </span>
            </div>
          </div>

          <div className="hero-art" aria-hidden="true">
            <div className="art-glow art-glow-a" />
            <div className="art-glow art-glow-b" />
            <div className="art-grid" />
            <figure className="art-card art-ref">
              <div className="art-ref-img">
                <img src="/sample-cover.jpg" alt="" draggable={false} />
                <span className="art-play">
                  <Play size={14} fill="currentColor" />
                </span>
              </div>
              <figcaption>
                <span>
                  <i className="art-dot" /> 参考爆款
                </span>
                <span>00:27</span>
              </figcaption>
            </figure>
            <div className="art-connector">
              <span />
              <ArrowRight size={16} />
            </div>
            <div className="art-card art-blueprint">
              <div className="art-card-head">
                <span>
                  <Layers size={13} /> 复刻蓝图
                </span>
                <code>blueprint.json</code>
              </div>
              <div className="art-bars">
                {ART_BARS.map((bar, i) => (
                  <i key={i} style={{ height: `${bar.h}%`, background: `linear-gradient(180deg, ${ROLE_META[bar.role].color}, ${ROLE_META[bar.role].color}44)` }} />
                ))}
              </div>
              <div className="art-chips">
                <span style={{ color: ROLE_META.hook.color }}>
                  <i style={{ background: ROLE_META.hook.color }} /> 钩子 2.5s
                </span>
                <span style={{ color: ROLE_META.point.color }}>
                  <i style={{ background: ROLE_META.point.color }} /> 干货 ×2
                </span>
                <span style={{ color: ROLE_META.cta.color }}>
                  <i style={{ background: ROLE_META.cta.color }} /> 行动
                </span>
              </div>
              <div className="art-card-foot">7 镜 · 平均 3.9s/镜 · 中速节奏</div>
            </div>
            <div className="art-card art-code">
              <div className="art-card-head">
                <span>
                  <Code size={13} /> Replica.tsx
                </span>
                <span className="art-badge-lime">可编辑工程</span>
              </div>
              <pre>
                <span className="c-purple">const</span> <span className="c-cream">beat</span> = {"{"}
                {"\n"}  role: <span className="c-lime">"hook"</span>, at: <span className="c-orange">0.0</span>,
                {"\n"}  text: <span className="c-lime">"别再走弯路"</span>,
                {"\n"}{"}"}
                <span className="c-dim">{"\n"}{"//"} 改文案、换素材、调样式，随时重渲染</span>
              </pre>
            </div>
            <div className="art-float art-float-a">
              <Scissors size={13} /> 节奏已拆解
            </div>
            <div className="art-float art-float-b">
              <Sparkles size={13} /> 文案与画面重写
            </div>
            <div className="art-float art-float-c">
              <Code size={13} /> 导出可编辑工程
            </div>
          </div>
        </section>

        {/* ------------------------------ Ingest ------------------------------ */}
        <section className="ingest-section" id="start">
          <div className={cx("ingest-panel panel", dragOver && "dragging")}>
            <div className="ingest-main">
              <div className="ingest-head">
                <div className="eyebrow eyebrow-soft">START HERE</div>
                <h2>分享链接丢进来，直接解析</h2>
                <p>粘贴抖音等平台的分享链接或整段分享文案，不用先保存视频；也可以拖入本地视频，或先用示例试试。</p>
              </div>

              <div
                className={cx("dropzone", file && "has-file", dragOver && "over")}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!file && !busy) inputRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if (!file && !busy && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (!busy) pickFile(e.dataTransfer.files?.[0]);
                }}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="video/*,.mp4,.mov,.webm,.mkv,.m4v"
                  hidden
                  onChange={(e) => {
                    pickFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {file && previewUrl ? (
                  <div className="file-preview" onClick={(e) => e.stopPropagation()}>
                    <video src={previewUrl} controls playsInline preload="metadata" />
                    <div className="file-chip">
                      <span className="file-chip-icon">
                        <Film size={15} />
                      </span>
                      <span className="file-chip-meta">
                        <strong>{file.name}</strong>
                        <span>
                          {formatBytes(file.size)} · 点击下方按钮开始拆解
                        </span>
                      </span>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setFile(null)}
                        aria-label="移除视频"
                        disabled={busy === "file"}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="drop-prompt">
                    <span className="drop-icon">
                      <UploadCloud size={25} />
                    </span>
                    <strong>拖入视频，或点击选择文件</strong>
                    <span>
                      MP4 / MOV / WebM / MKV · 建议 3 分钟以内 · 最大 {maxMb}MB
                    </span>
                  </div>
                )}
              </div>

              <div className="share-box">
                <div className="share-box-head">
                  <span>
                    <Link2 size={14} /> 直接分享解析
                  </span>
                  <span className="share-box-hint">不用先保存视频</span>
                </div>
                <textarea
                  rows={2}
                  value={shareText}
                  onChange={(e) => setShareText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void submitShare();
                    }
                  }}
                  placeholder="把抖音「分享 → 复制链接」得到的整段文字直接粘贴到这里，例如：1.53 U@L.WZ ... 标题 ... https://v.douyin.com/…"
                  aria-label="分享链接或分享文案"
                  disabled={busy !== null}
                />
                <div className="share-box-foot">
                  {shareText.trim() ? (
                    detectedUrl ? (
                      <span className="share-detected">
                        <Check size={11} strokeWidth={3} /> 已识别：{linkPreview(detectedUrl)}
                      </span>
                    ) : (
                      <span className="share-detected warn">未识别到链接，请粘贴完整分享文案</span>
                    )
                  ) : (
                    <span className="share-detected muted">抖音 / B站 / 小红书 / 快手 / 微博 / YouTube…</span>
                  )}
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => void submitShare()} disabled={busy !== null}>
                    {busy === "url" ? <Spinner size={14} /> : <Link2 size={14} />}
                    {busy === "url" ? "解析中…" : "解析并导入"}
                  </button>
                </div>
                {busy === "url" && (
                  <div className="share-busy-note">
                    <Spinner size={13} /> 正在解析分享链接并下载视频，请稍候；首次解析其他平台可能需要额外准备解析组件，请不要关闭页面。
                  </div>
                )}
              </div>
              <p className="ingest-hint">
                整段分享文案可以直接粘进来，会自动提取其中的链接。抖音公开视频直接解析；其他平台会尝试用 yt-dlp 解析（首次使用可能需要准备解析组件）。需要登录、付费或受保护的内容无法解析，请改用你有权使用的本地文件。
              </p>
            </div>

            <div className="ingest-side">
              <div className="ingest-side-head">
                <span>可选信息</span>
                <span className="ingest-step">更快进入状态</span>
              </div>
              <label className="field">
                <span className="field-label">项目标题</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="默认使用文件名"
                  disabled={busy !== null}
                />
              </label>
              <label className="field">
                <span className="field-label">
                  参考文案
                  <span className="field-hint">选填 · 口播 / 字幕 / 评论区里整理出的原文</span>
                </span>
                <textarea
                  rows={3}
                  value={referenceText}
                  onChange={(e) => setReferenceText(e.target.value)}
                  placeholder="粘贴后，拆解时会把文案对齐到对应镜头，蓝图更准确。不填也可以。"
                  disabled={busy !== null}
                />
              </label>
              <label className={cx("rights-check", !rights && error?.includes("授权") && "needs-attention")}>
                <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} disabled={busy !== null} />
                <span className="check-box">{rights && <Check size={13} strokeWidth={3} />}</span>
                <span>
                  <ShieldCheck size={14} /> 我确认拥有或已获授权使用该参考视频，并仅用于结构分析与学习。
                </span>
              </label>
              {error && (
                <div className="ingest-error" role="alert">
                  {error}
                </div>
              )}
              <button type="button" className="btn btn-primary btn-xl ingest-submit" onClick={() => void submitPrimary()} disabled={busy !== null}>
                {busy === "file" || busy === "url" ? <Spinner size={17} /> : file || detectedUrl ? <Scissors size={17} /> : <Link2 size={17} />}
                {busy === "file"
                  ? "上传并拆解中…"
                  : busy === "url"
                    ? "正在解析分享…"
                    : file
                      ? "一键拆解"
                      : detectedUrl
                        ? "解析分享并拆解"
                        : "一键拆解"}
                {busy === null && <ArrowRight size={17} />}
              </button>
              <div className="sample-row">
                <span>没有素材？</span>
                <button type="button" className="text-btn" onClick={useSample} disabled={busy !== null || !health?.sampleAvailable}>
                  {busy === "sample" ? <Spinner size={13} /> : <Sparkles size={13} />}
                  {busy === "sample" ? "正在载入示例…" : health?.sampleAvailable ? "用示例视频试试" : "示例未生成"}
                </button>
                <span className="sample-note">内置原创示例 · 无需授权</span>
              </div>
            </div>
          </div>
          <div className="ingest-foot">
            <span>
              <ShieldCheck size={13} /> 视频与工程只保存在本机 <code>./data</code>
            </span>
            <span>
              <Wand2 size={13} /> 未配置模型时使用本地模板，不发送任何内容到外部
            </span>
            <button type="button" className="text-btn" onClick={onShowProviders}>
              模型设置 <ArrowUpRight size={13} />
            </button>
          </div>
        </section>

        {/* ------------------------------ How ------------------------------ */}
        <section className="section" id="how">
          <div className="section-head">
            <div>
              <div className="eyebrow eyebrow-soft">THE WORKFLOW</div>
              <h2 className="section-title">
                三步，从参考片到<span>你的工程</span>
              </h2>
            </div>
            <p className="section-lead">不是换皮，是换骨。镜头节奏先被拆成结构化蓝图，再由你决定每一镜讲什么、长什么样。</p>
          </div>
          <div className="steps-grid">
            <article className="step-card panel">
              <div className="step-card-top">
                <span className="step-number">01</span>
                <span className="step-icon" style={{ color: ROLE_META.hook.color, background: `${ROLE_META.hook.color}14` }}>
                  <Scissors size={19} />
                </span>
              </div>
              <h3>拆开它</h3>
              <p>检测镜头切点、时长、画面能量与主色；粘贴或识别口播文案，把爆款拆成逐镜可读的蓝图。</p>
              <div className="step-visual step-visual-one" aria-hidden="true">
                {ART_BARS.map((bar, i) => (
                  <i key={i} style={{ height: `${Math.max(22, bar.h - 8)}%`, background: ROLE_META[bar.role].color }} />
                ))}
              </div>
            </article>
            <article className="step-card panel">
              <div className="step-card-top">
                <span className="step-number">02</span>
                <span className="step-icon" style={{ color: ROLE_META.point.color, background: `${ROLE_META.point.color}14` }}>
                  <Wand2 size={19} />
                </span>
              </div>
              <h3>换成你的内容</h3>
              <p>填主题、人群、卖点与动作引导。本地模板离线可跑；接入模型后，AI 逐镜重写标题、口播与画面提示词。</p>
              <div className="step-visual step-visual-two" aria-hidden="true">
                <span className="mini-field">
                  <em>主题</em> 一款给独立开发者的记账工具
                </span>
                <span className="mini-arrow">
                  <ArrowRight size={13} />
                </span>
                <span className="mini-field mint">
                  <em>新钩子</em> 记账 3 年，才发现流水线错了
                </span>
              </div>
            </article>
            <article className="step-card panel">
              <div className="step-card-top">
                <span className="step-number">03</span>
                <span className="step-icon" style={{ color: ROLE_META.context.color, background: `${ROLE_META.context.color}14` }}>
                  <Code size={19} />
                </span>
              </div>
              <h3>带走可编辑工程</h3>
              <p>导出 Remotion 代码工程、OTIO 时间线、字幕、分镜与素材。每一镜的文字、样式、节奏都能继续改，也能重新渲染。</p>
              <div className="step-visual step-visual-three" aria-hidden="true">
                <span className="file-pill">
                  <Code size={12} /> Replica.tsx
                </span>
                <span className="file-pill violet">
                  <Layers size={12} /> timeline.otio
                </span>
                <span className="file-pill lime">
                  <Captions size={12} /> captions.srt
                </span>
                <span className="file-pill mint">
                  <FileText size={12} /> storyboard.md
                </span>
              </div>
            </article>
          </div>
        </section>

        {/* ------------------------------ Exports ------------------------------ */}
        <section className="section" id="exports">
          <div className="exports-panel panel">
            <div className="exports-copy">
              <div className="eyebrow eyebrow-soft">EDITABLE BY DESIGN</div>
              <h2 className="section-title">
                你拿到的不是一条视频，
                <br />
                <span>是一整个能改的工程。</span>
              </h2>
              <p className="section-lead">
                成片只是预览。真正的交付物是结构清晰、可打开、可继续修改的工程包——文字是文本，画面是素材，节奏是数据。
              </p>
              <div className="format-grid">
                <div className="format-item">
                  <span className="format-icon" style={{ color: ROLE_META.hook.color }}>
                    <Code size={18} />
                  </span>
                  <div>
                    <strong>Remotion 工程</strong>
                    <p>React + TSX 逐帧可编辑，改文案、换素材、调样式、加动效。</p>
                  </div>
                </div>
                <div className="format-item">
                  <span className="format-icon" style={{ color: ROLE_META.context.color }}>
                    <Layers size={18} />
                  </span>
                  <div>
                    <strong>OpenTimelineIO 时间线</strong>
                    <p>画面 / 口播 / BGM 三轨，可将无字分镜片段导入支持的剪辑软件。</p>
                  </div>
                </div>
                <div className="format-item">
                  <span className="format-icon" style={{ color: ROLE_META.point.color }}>
                    <FileText size={18} />
                  </span>
                  <div>
                    <strong>字幕 · 脚本 · 分镜表</strong>
                    <p>SRT、Markdown 分镜、CSV 镜头清单与每镜画面提示词，随时复用。</p>
                  </div>
                </div>
                <div className="format-item">
                  <span className="format-icon" style={{ color: ROLE_META.proof.color }}>
                    <ArrowUpRight size={18} />
                  </span>
                  <div>
                    <strong>工程 JSON 与素材</strong>
                    <p>完整工程数据 + 背景图 / 配音 / 无字分镜片段 / 预览 MP4，可回到工作台继续编辑。</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="filetree-card">
              <div className="filetree-head">
                <span className="filetree-dots">
                  <i style={{ background: "#ff5c35" }} />
                  <i style={{ background: "#ffc24b" }} />
                  <i style={{ background: "#4dd6c1" }} />
                </span>
                <span>viralforge-export/</span>
                <span className="filetree-badge">
                  <Check size={11} /> 可编辑
                </span>
              </div>
              <pre className="filetree-pre">
                <span className="ft-dir">viralforge-export/</span>
                {"\n"}├─ <span className="ft-hot">remotion/</span> <span className="ft-comment"># React 视频工程，逐帧可改</span>
                {"\n"}│  ├─ src/<span className="ft-file">Replica.tsx</span> <span className="ft-comment"># 标题 / 字幕 / 动效</span>
                {"\n"}│  ├─ src/<span className="ft-file">timeline.ts</span> <span className="ft-comment"># 镜头数据（文案 / 时长 / 颜色）</span>
                {"\n"}│  └─ public/assets/ <span className="ft-comment"># 背景 / 配音 / BGM</span>
                {"\n"}├─ <span className="ft-violet">timeline.otio</span> <span className="ft-comment"># 画面 / 口播 / BGM 三轨</span>
                {"\n"}├─ <span className="ft-lime">captions.srt</span> <span className="ft-comment"># 字幕</span>
                {"\n"}├─ <span className="ft-lime">script.md</span> <span className="ft-comment"># 脚本 + 发布文案</span>
                {"\n"}├─ <span className="ft-lime">storyboard.md</span> <span className="ft-comment"># 带图分镜板</span>
                {"\n"}├─ <span className="ft-lime">shotlist.csv</span> <span className="ft-comment"># 镜头清单</span>
                {"\n"}├─ <span className="ft-lime">prompts.md</span> <span className="ft-comment"># 每镜画面提示词</span>
                {"\n"}├─ <span className="ft-file">project.json</span> <span className="ft-comment"># ViralForge 规范工程</span>
                {"\n"}├─ <span className="ft-file">preview.mp4</span> <span className="ft-comment"># 压平预览成片</span>
                {"\n"}├─ <span className="ft-file">cover.png</span> <span className="ft-comment"># 首镜封面帧</span>
                {"\n"}└─ assets/ <span className="ft-comment"># 背景 / 配音 / 无字分镜片段 / BGM</span>
                {"\n\n"}<span className="ft-comment"># 包里不包含参考视频原片与关键帧</span>
                {"\n"}<span className="ft-comment"># 结构可以学习，内容由你原创</span>
              </pre>
              <div className="filetree-foot">
                <span>
                  <Code size={13} /> <code>cd remotion && npm install && npm run studio</code>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ Recent ------------------------------ */}
        {projects.length > 0 && (
          <section className="section" id="recent">
            <div className="section-head compact">
              <div>
                <div className="eyebrow eyebrow-soft">YOUR PROJECTS</div>
                <h2 className="section-title">最近工程</h2>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={refreshProjects}>
                <RefreshCw size={13} /> 刷新
              </button>
            </div>
            <div className="recent-grid">
              {projects.map((p) => {
                const status = summaryStatus(p);
                return (
                  <article key={p.id} className="recent-card panel" onClick={() => onOpenProject(p.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpenProject(p.id)}>
                    <div className="recent-thumb">
                      {p.thumb ? (
                        <img src={mediaUrl(p.id, p.thumb, p.thumbVersion)} alt="" loading="lazy" draggable={false} />
                      ) : (
                        <div className="recent-thumb-empty">
                          <Film size={22} />
                        </div>
                      )}
                      <span className={cx("recent-status", `tone-${status.tone}`)}>
                        {status.tone === "work" && <LoaderCircle size={11} className="spin" />}
                        {status.label}
                      </span>
                    </div>
                    <div className="recent-body">
                      <div className="recent-title-row">
                        <h3>{p.title}</h3>
                        <button
                          type="button"
                          className="icon-btn recent-delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm(`删除工程「${p.title}」？本地文件会一并删除，且无法恢复。`)) onDeleteProject(p.id);
                          }}
                          aria-label="删除工程"
                          title="删除工程"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <div className="recent-meta">
                        <span>
                          <Clock3 size={12} /> {formatDuration(p.durationSec)}
                        </span>
                        <span>{aspectLabel(p.aspect)}</span>
                        <span>{p.mode === "ai" ? "AI 生成" : p.mode === "local" ? "本地模板" : "待焕新"}</span>
                      </div>
                      <div className="recent-foot">
                        <span>{new Date(p.updatedAt).toLocaleDateString("zh-CN", { month: "short", day: "numeric" })} 更新</span>
                        <span className="recent-open">
                          打开工程 <ArrowRight size={14} />
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* ------------------------------ Closing ------------------------------ */}
        <section className="closing">
          <div className="closing-inner">
            <div className="closing-mark">
              <BrandMark size={34} />
            </div>
            <h2>
              用结构复刻，
              <br />
              <span>不用内容搬运。</span>
            </h2>
            <p>开源、可自部署、模型可插拔。你的下一条爆款，应该长成你自己的样子。</p>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => {
                document.getElementById("start")?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
            >
              <UploadCloud size={17} /> 现在开始拆一条
            </button>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="footer-left">
          <Brand compact />
          <span>只学结构，不搬内容。</span>
        </div>
        <div className="footer-right">
          <button type="button" className="text-btn" onClick={onShowProviders}>
            模型
          </button>
          <span>MIT License</span>
          <span>请遵守原创与 AI 内容标识规范</span>
        </div>
      </footer>
    </div>
  );
}
