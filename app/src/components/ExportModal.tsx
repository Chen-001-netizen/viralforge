import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Captions,
  CheckCircle2,
  Code,
  Download,
  FileText,
  Layers,
  Package,
  RefreshCw,
} from "lucide-react";
import type { Project } from "../../../shared/types.ts";
import { EXPORT_STEPS, formatBytes, isExportFresh } from "../../../shared/meta.ts";
import { exportDownloadUrl } from "../api";
import { Modal, ModalClose, ProgressBar, StepList, cx } from "./ui";

const CONTENTS = [
  {
    icon: <Code size={17} />,
    title: "Remotion 可编辑工程",
    desc: "React + TSX，逐帧可编辑；文案、样式、动效、音轨都在源码里，可打开 Studio 预览并渲染。",
    tag: ".tsx",
    color: "#ff5c35",
  },
  {
    icon: <Layers size={17} />,
    title: "OpenTimelineIO 时间线",
    desc: "画面 / 口播 / BGM 三轨，逐镜切点与素材引用完整；可导入支持 OTIO 的剪辑工具。",
    tag: ".otio",
    color: "#8b7cff",
  },
  {
    icon: <FileText size={17} />,
    title: "工程文件 + 字幕 + 分镜",
    desc: "project.json（可回到工作台继续编辑）、captions.srt、script.md、storyboard.md、shotlist.csv、prompts.md。",
    tag: ".json / .srt / .md",
    color: "#d8ff4f",
  },
  {
    icon: <Captions size={17} />,
    title: "素材与预览成片",
    desc: "背景图、逐镜配音、无字分镜片段、BGM，以及压平后的 preview.mp4 与封面帧 cover.png。",
    tag: ".mp4 / .png / .wav",
    color: "#4dd6c1",
  },
];

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  onExport: () => Promise<void>;
}

export function ExportModal({ open, onClose, project, onExport }: ExportModalProps) {
  const state = project.exportState;
  const fresh = isExportFresh(project);
  const running = state.status === "running";
  const [localError, setLocalError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const lastAutoRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      setLocalError(null);
      setStarting(false);
    }
  }, [open]);

  // Auto-download once per generated bundle when the dialog is open.
  useEffect(() => {
    if (!open || !fresh || !state.generatedAt) return;
    if (lastAutoRef.current === state.generatedAt) return;
    lastAutoRef.current = state.generatedAt;
    const a = document.createElement("a");
    a.href = exportDownloadUrl(project.id);
    a.download = state.filename ?? "viralforge-export.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, [open, fresh, state.generatedAt, state.filename, project.id]);

  const start = async () => {
    setLocalError(null);
    setStarting(true);
    try {
      await onExport();
    } catch (err: any) {
      setLocalError(err?.message ? String(err.message) : "导出失败，请稍后重试");
    } finally {
      setStarting(false);
    }
  };

  const busy = running || starting;
  const canDownload = fresh && state.status === "done" && !busy;
  const staleDone = state.status === "done" && !fresh && !running;
  const failed = state.status === "failed" && !running;

  return (
    <Modal open={open} onClose={onClose} width={760} dismissible={!busy} labelledBy="export-modal-title" className="export-modal">
      <div className="modal-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> EXPORT
          </div>
          <h3 id="export-modal-title" className="modal-title">
            导出可编辑工程
          </h3>
          <p className="modal-sub">不是一个改不动的成片，而是一整个可以继续修改、重新渲染的工程包。</p>
        </div>
        <ModalClose onClose={onClose} disabled={busy} />
      </div>

      <div className="export-modal-body">
        {running ? (
          <div className="export-progress">
            <div className="export-progress-orb">
              <Package size={26} />
            </div>
            <div className="export-progress-main">
              <div className="export-progress-label">
                <span>{state.stage || "准备导出"}</span>
                <strong>{Math.round(state.progress || 0)}%</strong>
              </div>
              <ProgressBar value={state.progress} tone="lime" />
            </div>
            <div className="export-progress-steps">
              <StepList steps={EXPORT_STEPS} progress={state.progress} status="running" />
            </div>
            <div className="export-progress-tip">正在渲染无字分镜片段、生成 Remotion 工程与时间线，并打包素材。工程包生成后会自动下载。</div>
          </div>
        ) : canDownload ? (
          <div className="export-success">
            <div className="success-icon">
              <CheckCircle2 size={26} />
            </div>
            <h4>工程包已就绪</h4>
            <p>
              <code>{state.filename}</code> · {formatBytes(state.sizeBytes)}
              {state.generatedAt ? ` · ${new Date(state.generatedAt).toLocaleTimeString("zh-CN", { hour12: false })}` : ""}
            </p>
            <div className="export-success-actions">
              <a className="btn btn-primary btn-lg" href={exportDownloadUrl(project.id)} download={state.filename ?? "viralforge-export.zip"}>
                <Download size={17} /> 下载工程包（.zip）
              </a>
              <button type="button" className="btn btn-ghost btn-lg" onClick={start} disabled={busy}>
                <RefreshCw size={15} /> 重新打包
              </button>
            </div>
            <div className="export-formats">
              {(state.formats ?? []).map((f) => (
                <span key={f}>
                  <CheckCircle2 size={12} /> {f}
                </span>
              ))}
            </div>
            <div className="export-tip">
              <strong>下一步</strong>：解压后进入 <code>remotion/</code>，运行 <code>npm install</code> 与 <code>npm run studio</code> 就能逐帧编辑；也可以把{" "}
              <code>timeline.otio</code> 导入剪辑软件。详细说明在包内 <code>README.md</code>。
            </div>
          </div>
        ) : (
          <>
            {(localError || failed) && (
              <div className="form-error">
                <AlertTriangle size={15} />
                <div>
                  <strong>导出失败</strong>
                  <span>{localError ?? state.error ?? "请稍后重试"}</span>
                </div>
              </div>
            )}
            {staleDone && !localError && (
              <div className="form-notice">
                成片内容在上次导出后有更新。请重新打包，确保工程包与当前版本一致。
              </div>
            )}
            <div className="export-contents">
              {CONTENTS.map((item) => (
                <div className="export-item" key={item.title}>
                  <span className="export-item-icon" style={{ color: item.color, background: `${item.color}14`, borderColor: `${item.color}30` }}>
                    {item.icon}
                  </span>
                  <div className="export-item-copy">
                    <div className="export-item-title">
                      {item.title} <code>{item.tag}</code>
                    </div>
                    <p>{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="export-note">
              <AlertTriangle size={14} />
              <span>
                工程包只包含你生成或上传的素材，<strong>不包含参考视频原片与参考关键帧</strong>。本地合成的 BGM
                是占位音轨，公开商用前建议替换为已授权音乐，并按当地规定标注 AI 生成内容。
              </span>
            </div>
          </>
        )}
      </div>

      {!running && !canDownload && (
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            稍后再说
          </button>
          <button type="button" className="btn btn-primary btn-lg" onClick={start} disabled={busy}>
            {starting ? <span className="btn-spinner" /> : <Download size={17} />}
            {starting ? "正在启动…" : staleDone || failed ? "重新打包并下载" : "生成并下载工程包"}
          </button>
        </div>
      )}
      {running && (
        <div className="modal-foot">
          <span className="foot-note">打包完成后会自动下载；也可以关闭窗口，导出会在后台继续。</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            在后台继续
          </button>
        </div>
      )}
    </Modal>
  );
}
