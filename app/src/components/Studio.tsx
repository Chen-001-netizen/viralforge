import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  Info,
  LoaderCircle,
  Package,
  RefreshCw,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { BeatJobState, HealthInfo, Project, ProjectPatch, RemixBeat, RemixBrief } from "../../../shared/types.ts";
import {
  ANALYSIS_STEPS,
  aspectLabel,
  formatDuration,
  isPreviewFresh,
  timelineEnd,
} from "../../../shared/meta.ts";
import { api, errorMessage, mediaUrl } from "../api";
import { BlueprintView } from "./BlueprintView";
import { RemixWorkspace } from "./RemixWorkspace";
import { RemixModal } from "./RemixModal";
import { ExportModal } from "./ExportModal";
import { Brand } from "./Brand";
import { Spinner, StepList, cx } from "./ui";

export interface StudioProps {
  project: Project | null;
  projectId: string;
  loading: boolean;
  health: HealthInfo | null;
  onBack: () => void;
  onProjectUpdate: (project: Project) => void;
  onRefreshProject: () => Promise<void>;
  notify: (text: string, tone?: "ok" | "error" | "info") => void;
  onShowProviders: () => void;
}

type SaveState = "idle" | "saving" | "saved" | "error";

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function TitleInput({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled?: boolean;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) setDraft(value);
  }, [value]);
  return (
    <input
      className="title-input"
      type="text"
      value={draft}
      disabled={disabled}
      maxLength={100}
      aria-label="项目标题"
      title="点击修改项目标题"
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        focusedRef.current = false;
        const next = draft.trim();
        if (next && next !== value) onCommit(next);
        else setDraft(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function AnalysisRing({ value }: { value: number }) {
  const radius = 80;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="ring">
      <svg width="214" height="214" viewBox="0 0 214 214" aria-hidden="true">
        <defs>
          <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff5c35" />
            <stop offset="55%" stopColor="#ffb347" />
            <stop offset="100%" stopColor="#d8ff4f" />
          </linearGradient>
        </defs>
        <circle cx="107" cy="107" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
        <circle
          cx="107"
          cy="107"
          r={radius}
          fill="none"
          stroke="url(#ringGrad)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct / 100)}
          transform="rotate(-90 107 107)"
          style={{ transition: "stroke-dashoffset 0.5s ease" }}
        />
      </svg>
      <div className="ring-center">
        <strong>{Math.round(pct)}%</strong>
        <span>分析进度</span>
      </div>
    </div>
  );
}

export function Studio({
  project,
  projectId,
  loading,
  health,
  onBack,
  onProjectUpdate,
  onRefreshProject,
  notify,
  onShowProviders,
}: StudioProps) {
  const [mode, setMode] = useState<"blueprint" | "remix">("blueprint");
  const [selectedBeatId, setSelectedBeatId] = useState<string | null>(null);
  const [briefOpen, setBriefOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [regen, setRegen] = useState<BeatJobState | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [retrying, setRetrying] = useState(false);
  const projectRef = useRef<Project | null>(project);
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const autoOpenedRef = useRef<string | null>(null);
  const prevRemixRef = useRef<string>("none");
  const prevRenderRef = useRef<string>("none");
  const prevAnalysisRef = useRef<string>("none");
  const regenTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (regenTimerRef.current) window.clearTimeout(regenTimerRef.current);
    };
  }, []);

  /* ---------------- project switch ---------------- */
  useEffect(() => {
    if (!project) return;
    const firstBeat = project.remix.beats[0]?.id ?? null;
    setMode(project.remix.status === "done" ? "remix" : "blueprint");
    setSelectedBeatId((prev) => (prev && project.remix.beats.some((b) => b.id === prev) ? prev : firstBeat));
    setBriefOpen(false);
    setExportOpen(false);
    setRegen(null);
    setSaveState("idle");
    dirtyRef.current = false;
    autoOpenedRef.current = null;
    prevRemixRef.current = project.remix.status;
    prevRenderRef.current = project.render.status;
    prevAnalysisRef.current = project.analysis.status;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  /* ---------------- auto-open brief after analysis ---------------- */
  useEffect(() => {
    if (!project) return;
    if (autoOpenedRef.current === project.id) return;
    if (project.analysis.status === "done" && (project.remix.status === "none" || project.remix.status === "failed")) {
      autoOpenedRef.current = project.id;
      setMode("blueprint");
      setBriefOpen(true);
    }
  }, [project?.id, project?.analysis.status, project?.remix.status]);

  /* ---------------- status transitions ---------------- */
  useEffect(() => {
    if (!project) return;
    const prev = prevAnalysisRef.current;
    const cur = project.analysis.status;
    if (prev !== cur) {
      if (cur === "failed") notify(`拆解失败：${project.analysis.error ?? "未知错误"}`, "error");
      prevAnalysisRef.current = cur;
    }
  }, [project?.analysis.status, project?.analysis.error, project?.id, notify]);

  useEffect(() => {
    if (!project) return;
    const prev = prevRemixRef.current;
    const cur = project.remix.status;
    if (prev !== cur) {
      if (cur === "done") {
        setMode("remix");
        setBriefOpen(false);
        setSelectedBeatId((old) => (old && project.remix.beats.some((b) => b.id === old) ? old : project.remix.beats[0]?.id ?? null));
        setSaveState("idle");
        notify("你的版本已生成，可以逐镜精修了", "ok");
      } else if (cur === "failed") {
        notify(`生成失败：${project.remix.error ?? "未知错误"}`, "error");
      }
      prevRemixRef.current = cur;
    }
  }, [project?.remix.status, project?.id, project?.remix.error, project?.remix.beats, notify]);

  useEffect(() => {
    if (!project) return;
    const prev = prevRenderRef.current;
    const cur = project.render.status;
    if (prev !== cur) {
      if (cur === "done") notify("预览成片已生成，可下载或继续编辑", "ok");
      else if (cur === "failed") notify(`渲染失败：${project.render.error ?? "未知错误"}`, "error");
      prevRenderRef.current = cur;
    }
  }, [project?.render.status, project?.render.error, project?.id, notify]);

  /* ---------------- persistence ---------------- */
  const buildPatch = (p: Project): ProjectPatch => ({
    title: p.title,
    order: p.remix.beats.map((b) => b.id),
    beats: p.remix.beats.map((b) => ({
      id: b.id,
      durationSec: round3(b.endSec - b.startSec),
      role: b.role,
      headline: b.headline,
      subtitle: b.subtitle,
      narration: b.narration,
      visualPrompt: b.visualPrompt,
      description: b.description,
      motion: b.motion,
      accent: b.accent,
    })),
  });

  const persist = useCallback((): Promise<void> => {
    const task = saveChainRef.current.then(async () => {
      while (dirtyRef.current) {
        dirtyRef.current = false;
        const p = projectRef.current;
        if (!p || p.remix.status !== "done") continue;
        setSaveState("saving");
        try {
          await api.patchProject(p.id, buildPatch(p));
        } catch (err) {
          dirtyRef.current = true;
          setSaveState("error");
          notify(`保存失败：${errorMessage(err)}`, "error");
          throw err;
        }
      }
      setSaveState("saved");
    });
    saveChainRef.current = task.catch(() => undefined);
    return task;
  }, [notify]);

  const schedulePersist = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void persist().catch(() => undefined);
    }, 650);
  }, [persist]);

  const flushSave = useCallback(async (): Promise<boolean> => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) {
      await saveChainRef.current;
      return true;
    }
    try {
      await persist();
      return !dirtyRef.current;
    } catch {
      return false;
    }
  }, [persist]);

  const applyEdit = (mutator: (draft: Project) => void, touchRemix = true) => {
    const cur = projectRef.current;
    if (!cur) return;
    const draft = structuredClone(cur) as Project;
    mutator(draft);
    if (touchRemix) draft.remix.updatedAt = new Date().toISOString();
    projectRef.current = draft;
    onProjectUpdate(draft);
    dirtyRef.current = true;
    setSaveState("saving");
    schedulePersist();
  };

  const handleEditBeat = (id: string, patch: Partial<RemixBeat> & { durationSec?: number }) => {
    applyEdit((draft) => {
      const beat = draft.remix.beats.find((b) => b.id === id);
      if (!beat) return;
      const { durationSec, ...fields } = patch as Partial<RemixBeat> & { durationSec?: number };
      Object.assign(beat, fields);
      if (durationSec !== undefined) {
        const target = Math.min(30, Math.max(0.4, Math.round(Number(durationSec) * 10) / 10));
        const durations = draft.remix.beats.map((b) => (b.id === id ? target : b.endSec - b.startSec));
        let cursor = 0;
        draft.remix.beats.forEach((b, i) => {
          b.index = i;
          b.startSec = round3(cursor);
          cursor += durations[i];
          b.endSec = round3(cursor);
        });
      }
    });
  };

  const handleMoveBeat = (id: string, dir: -1 | 1) => {
    applyEdit((draft) => {
      const beats = draft.remix.beats;
      const i = beats.findIndex((b) => b.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= beats.length) return;
      [beats[i], beats[j]] = [beats[j], beats[i]];
      let cursor = 0;
      beats.forEach((b, idx) => {
        const dur = b.endSec - b.startSec;
        b.index = idx;
        b.startSec = round3(cursor);
        cursor += dur;
        b.endSec = round3(cursor);
      });
    });
  };

  const handleTitleCommit = (title: string) => {
    applyEdit((draft) => {
      draft.title = title;
    }, false);
  };

  /* ---------------- actions ---------------- */
  const handleGenerate = async (brief: RemixBrief, genMode: "local" | "ai") => {
    if (!projectRef.current) return;
    const ok = await flushSave();
    if (!ok) throw new Error("当前修改尚未保存成功，请稍后重试");
    await api.remix(projectRef.current.id, brief, genMode);
    await onRefreshProject();
  };

  const runBeatJob = async (
    beatId: string,
    kind: BeatJobState["kind"],
    startJob: (projectId: string) => Promise<{ jobId: string }>,
    successText: string,
  ) => {
    if (!projectRef.current || regen) return;
    if (projectRef.current.render.status === "running" || projectRef.current.exportState.status === "running") {
      notify("请等待当前的渲染 / 导出任务完成后再重绘", "info");
      return;
    }
    const ok = await flushSave();
    if (!ok) return;
    const projectIdCaptured = projectRef.current.id;
    setRegen({ beatId, kind, stage: "排队中", progress: 0 });
    try {
      const { jobId } = await startJob(projectIdCaptured);
      const poll = async () => {
        if (!mountedRef.current) return;
        try {
          const job = await api.job(jobId);
          if (!mountedRef.current) return;
          setRegen({ beatId, kind, stage: job.stage, progress: job.progress });
          if (job.status === "running") {
            regenTimerRef.current = window.setTimeout(poll, 650);
            return;
          }
          const fresh = await api.getProject(projectIdCaptured);
          if (!mountedRef.current) return;
          projectRef.current = fresh;
          onProjectUpdate(fresh);
          setRegen(null);
          if (job.status === "done") notify(successText, "ok");
          else notify(job.error ?? (kind === "preview" ? "本镜画面预览生成失败" : "本镜重新生成失败"), "error");
        } catch (err) {
          if (!mountedRef.current) return;
          setRegen(null);
          notify(`查询生成进度失败：${errorMessage(err)}`, "error");
        }
      };
      regenTimerRef.current = window.setTimeout(poll, 450);
    } catch (err) {
      setRegen(null);
      notify(`${kind === "preview" ? "生成预览" : "重新生成"}失败：${errorMessage(err)}`, "error");
    }
  };

  const handleRegenerate = (beatId: string, rewriteCopy: boolean, instruction: string) =>
    void runBeatJob(
      beatId,
      "beat",
      (projectId) => api.regenerateBeat(projectId, beatId, { rewriteCopy, instruction }),
      "本镜已重新生成",
    );

  const handleGeneratePreview = (beatId: string) =>
    void runBeatJob(beatId, "preview", (projectId) => api.generatePreview(projectId, beatId), "本镜画面预览已生成");

  const handleUploadAsset = async (beatId: string, file: File) => {
    if (!projectRef.current || regen) return;
    const ok = await flushSave();
    if (!ok) return;
    try {
      const fresh = await api.uploadAsset(projectRef.current.id, beatId, file);
      projectRef.current = fresh;
      onProjectUpdate(fresh);
      notify("已替换本镜背景素材", "ok");
    } catch (err) {
      notify(`上传失败：${errorMessage(err)}`, "error");
    }
  };

  const handleRender = async () => {
    if (!projectRef.current) return;
    const ok = await flushSave();
    if (!ok) return;
    try {
      await api.render(projectRef.current.id);
      await onRefreshProject();
    } catch (err) {
      notify(`无法开始渲染：${errorMessage(err)}`, "error");
    }
  };

  const handleExport = async () => {
    if (!projectRef.current) return;
    const ok = await flushSave();
    if (!ok) throw new Error("修改尚未保存成功，请稍后重试");
    await api.exportProject(projectRef.current.id);
    await onRefreshProject();
  };

  const handleBack = async () => {
    if (projectRef.current?.remix.status === "done") {
      const ok = await flushSave();
      if (!ok && !window.confirm("有修改尚未保存成功，仍要返回首页吗？")) return;
    }
    onBack();
  };

  const handleRetryAnalysis = async () => {
    if (!projectRef.current || retrying) return;
    setRetrying(true);
    try {
      await api.analyze(projectRef.current.id);
      await onRefreshProject();
    } catch (err) {
      notify(errorMessage(err), "error");
    } finally {
      setRetrying(false);
    }
  };

  /* ---------------- render ---------------- */
  if (loading || !project) {
    return (
      <div className="studio studio-loading">
        <div className="studio-loading-inner">
          <Spinner size={26} />
          <strong>正在打开工程…</strong>
          <span>{projectId}</span>
        </div>
      </div>
    );
  }

  const analysisDone = project.analysis.status === "done";
  const remixDone = project.remix.status === "done";
  const beatCount = remixDone ? project.remix.beats.length : project.reference.beats.length;
  const duration = remixDone ? timelineEnd(project.remix.beats) : project.source.durationSec;
  const renderRunning = project.render.status === "running";
  const exportRunning = project.exportState.status === "running";
  const previewFresh = isPreviewFresh(project);
  const regenActive = regen !== null;
  const busy = renderRunning || exportRunning || regenActive || project.remix.status === "running";
  const showsWorkspace = mode === "remix" && remixDone;
  const previewUrl = mediaUrl(project.id, project.render.previewPath, project.render.previewUpdatedAt);

  return (
    <div className="studio">
      <header className="studio-header">
        <div className="studio-left">
          <button type="button" className="icon-btn" onClick={handleBack} title="返回首页" aria-label="返回首页">
            <ArrowLeft size={18} />
          </button>
          <Brand compact />
          <span className="header-divider" />
          <div className="studio-title-wrap">
            <TitleInput value={project.title} disabled={project.remix.status === "running"} onCommit={handleTitleCommit} />
            <span className={cx("save-state", saveState === "error" && "error")}>
              {saveState === "saving" && (
                <>
                  <LoaderCircle size={11} className="spin" /> 保存中
                </>
              )}
              {saveState === "saved" && (
                <>
                  <Check size={11} /> 已保存
                </>
              )}
              {saveState === "error" && (
                <>
                  <AlertTriangle size={11} /> 未保存
                </>
              )}
            </span>
          </div>
          {analysisDone && (
            <div className="studio-chips">
              <span>{beatCount} 镜</span>
              <span>{duration.toFixed(1)}s</span>
              <span>{aspectLabel(project.source.aspect)}</span>
              {remixDone && (
                <span className={cx("mode-pill", project.remix.mode === "ai" && "ai")}>
                  {project.remix.mode === "ai" ? <Sparkles size={11} /> : null}
                  {project.remix.mode === "ai" ? "AI 生成" : "本地模板"}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="studio-right">
          {remixDone && (
            <div className="mode-tabs" role="tablist" aria-label="工作区视图">
              <button type="button" className={cx(mode === "remix" && "active")} onClick={() => setMode("remix")}>
                成片工程
              </button>
              <button type="button" className={cx(mode === "blueprint" && "active")} onClick={() => setMode("blueprint")}>
                拆解蓝图
              </button>
            </div>
          )}
          {analysisDone && (
            <button
              type="button"
              className="btn btn-ghost btn-sm header-hide-sm"
              onClick={() => setBriefOpen(true)}
              disabled={project.remix.status === "running"}
              title="重新填写主题与卖点，生成一版新的成片"
            >
              <Wand2 size={14} /> 焕新设置
            </button>
          )}
          {remixDone && (
            <>
              {renderRunning ? (
                <button type="button" className="btn btn-soft btn-sm" disabled>
                  <Spinner size={14} /> 渲染中 {Math.round(project.render.progress)}%
                </button>
              ) : previewFresh ? (
                <>
                  <a className="btn btn-soft btn-sm" href={previewUrl} download="viralforge-preview.mp4" title="下载压平预览 MP4">
                    <Download size={14} /> <span className="btn-label-wide">预览 MP4</span>
                  </a>
                  <button type="button" className="icon-btn" onClick={handleRender} title="重新渲染预览" aria-label="重新渲染预览" disabled={busy}>
                    <RefreshCw size={15} />
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-soft btn-sm" onClick={handleRender} disabled={busy} title="按当前成片渲染预览 MP4">
                  <RefreshCw size={14} /> {project.render.status === "done" ? "更新预览" : "渲染预览"}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setExportOpen(true)}
            disabled={!remixDone || project.remix.status === "running"}
            title={remixDone ? "导出可编辑工程包" : "先生成成片，再导出工程"}
          >
            <Package size={15} /> 导出工程
          </button>
        </div>
      </header>

      <div className="studio-main">
        {!analysisDone ? (
          project.analysis.status === "failed" ? (
            <div className="analysis-view">
              <div className="analysis-panel panel analysis-failed">
                <span className="failed-icon">
                  <AlertTriangle size={26} />
                </span>
                <h2>拆解没有完成</h2>
                <p className="failed-reason">{project.analysis.error ?? "处理参考视频时出现了问题"}</p>
                {project.analysis.warnings.length > 0 && (
                  <ul className="failed-list">
                    {project.analysis.warnings.slice(0, 4).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
                <div className="failed-actions">
                  <button type="button" className="btn btn-primary" onClick={handleRetryAnalysis} disabled={retrying}>
                    {retrying ? <Spinner size={15} /> : <RefreshCw size={15} />} 重试拆解
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={onBack}>
                    返回首页
                  </button>
                </div>
                <p className="analysis-tip">
                  <Info size={14} /> 常见原因：视频编码无法解码、上传中断，或配置的模型接口返回错误。也可以尝试换一个 MP4 文件。
                </p>
              </div>
            </div>
          ) : (
            <div className="analysis-view">
              <div className="analysis-panel panel">
                <div className="analysis-left">
                  <div className="eyebrow">
                    <span className="eyebrow-dot" /> ANALYZING REFERENCE
                  </div>
                  <h2>正在拆解这条视频</h2>
                  <p className="analysis-file">
                    {project.source.name} · {project.source.width}×{project.source.height} · {formatDuration(project.source.durationSec)}
                  </p>
                  <AnalysisRing value={project.analysis.progress} />
                  <div className="analysis-current">
                    当前步骤
                    <strong>{project.analysis.stage || "准备中"}</strong>
                  </div>
                </div>
                <div className="analysis-right">
                  <div className="analysis-right-head">
                    <span>拆解流程</span>
                    <span className="analysis-filename-ellipsis">{project.title}</span>
                  </div>
                  <StepList steps={ANALYSIS_STEPS} progress={project.analysis.progress} status="running" />
                  <div className="analysis-tip">
                    <Info size={14} />
                    拆解完成后会自动弹出焕新设置。你也可以先返回首页，任务会在后台继续，稍后从「最近工程」回来。
                  </div>
                </div>
              </div>
            </div>
          )
        ) : (
          <>
            {showsWorkspace && project.remix.mode === "local" && (
              <div className="studio-banner local-banner">
                <Sparkles size={14} />
                <span>
                  当前成片由<strong>本地模板</strong>生成：演示画面 + {project.remix.beats.some((b) => b.voice) ? "系统语音" : "无配音"} + 本地合成节拍。接入模型后可生成更贴合主题的文案与真实 AI 素材。
                </span>
                <button type="button" className="text-btn" onClick={onShowProviders}>
                  接入模型
                </button>
              </div>
            )}
            {showsWorkspace && project.remix.warnings.length > 0 && (
              <div className="studio-banner warn-banner" title={project.remix.warnings.join("\n")}>
                <AlertTriangle size={14} />
                <span>
                  {project.remix.warnings.slice(0, 2).join(" · ")}
                  {project.remix.warnings.length > 2 ? `（另有 ${project.remix.warnings.length - 2} 条）` : ""}
                </span>
              </div>
            )}
            {showsWorkspace ? (
              <RemixWorkspace
                project={project}
                health={health}
                selectedBeatId={selectedBeatId}
                onSelectBeat={setSelectedBeatId}
                disabled={busy}
                regen={regen}
                onEditBeat={handleEditBeat}
                onMoveBeat={handleMoveBeat}
                onRegenerateBeat={handleRegenerate}
                onGeneratePreviewBeat={handleGeneratePreview}
                onUploadAsset={handleUploadAsset}
              />
            ) : (
              <div className="blueprint-scroll">
                <BlueprintView
                  project={project}
                  onRemixClick={() => setBriefOpen(true)}
                  onSwitchToRemix={remixDone ? () => setMode("remix") : undefined}
                />
              </div>
            )}
          </>
        )}
      </div>

      <RemixModal
        open={briefOpen}
        onClose={() => setBriefOpen(false)}
        project={project}
        health={health}
        onGenerate={handleGenerate}
        onShowProviders={onShowProviders}
      />
      {remixDone && (
        <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} project={project} onExport={handleExport} />
      )}
    </div>
  );
}
