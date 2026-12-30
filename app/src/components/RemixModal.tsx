import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  AudioLines,
  ArrowRight,
  Check,
  Cpu,
  Image as ImageIcon,
  Mic,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { HealthInfo, Project, RemixBrief, RemixMode } from "../../../shared/types.ts";
import {
  REMIX_STEPS,
  ROLE_META,
  TONE_PRESETS,
  formatDuration,
  suggestedBrief,
  timelineEnd,
} from "../../../shared/meta.ts";
import { Modal, ModalClose, ProgressBar, StepList, cx } from "./ui";
import { ProviderIcon } from "./ProviderIcon";

export interface RemixModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  health: HealthInfo | null;
  onGenerate: (brief: RemixBrief, mode: "local" | "ai") => Promise<void>;
  onShowProviders: () => void;
}

export function RemixModal({ open, onClose, project, health, onGenerate, onShowProviders }: RemixModalProps) {
  const [brief, setBrief] = useState<RemixBrief>(() => suggestedBrief(project));
  const [mode, setMode] = useState<RemixMode>("local");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const llmReady = Boolean(health?.providers.llm.enabled);
  const busyState = project.remix.status === "running" || project.remix.status === "pending";
  const busy = busyState || submitting;
  const failed = project.remix.status === "failed";
  const willOverwrite = project.remix.status === "done";

  useEffect(() => {
    if (!open) return;
    setBrief(project.remix.brief ? { ...project.remix.brief } : suggestedBrief(project));
    setMode(project.remix.mode ?? (llmReady ? "ai" : "local"));
    setSubmitting(false);
    setError(null);
    // Only reset when the dialog opens or switches project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project.id]);

  useEffect(() => {
    if (!llmReady && mode === "ai") setMode("local");
  }, [llmReady, mode]);

  const refCount = project.reference.beats.length;
  const total = timelineEnd(project.remix.beats) || project.source.durationSec;
  const roles = [...new Set(project.reference.beats.map((b) => ROLE_META[b.role].label))];

  const update = (patch: Partial<RemixBrief>) => setBrief((prev) => ({ ...prev, ...patch }));

  const submit = async () => {
    setError(null);
    if (!brief.topic.trim()) {
      setError("请先填写要焕新的主题或产品名称");
      return;
    }
    setSubmitting(true);
    try {
      await onGenerate(
        {
          ...brief,
          topic: brief.topic.trim(),
          audience: brief.audience.trim(),
          sellingPoints: brief.sellingPoints.trim(),
          tone: brief.tone.trim() || TONE_PRESETS[0],
          cta: brief.cta.trim() || "关注我，了解更多",
        },
        llmReady ? mode : "local",
      );
    } catch (err: any) {
      setError(err?.message ? String(err.message) : "生成失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width={800} dismissible={!busy} labelledBy="remix-modal-title" className="remix-modal">
      <div className="modal-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> {willOverwrite && !busy ? "REMAKE AGAIN" : "REMAKE"}
          </div>
          <h3 id="remix-modal-title" className="modal-title">
            {busy ? "正在生成你的版本" : willOverwrite ? "重新焕新一版" : "把它变成你的版本"}
          </h3>
          <p className="modal-sub">
            {busy
              ? "保留原片的节奏骨架，逐镜重写文案、画面与配音。请稍候，生成期间可以看着进度条发呆。"
              : "保留原片的镜头顺序、切点与角色功能，把内容和表达换成你的。"}
          </p>
        </div>
        <ModalClose onClose={onClose} disabled={busy} />
      </div>

      {busy ? (
        <div className="remix-progress-view">
          <div className="remix-progress-top">
            <div className="remix-progress-orb">
              <Wand2 size={26} />
            </div>
            <div className="remix-progress-main">
              <div className="remix-progress-label">
                <span>{project.remix.stage || "准备焕新"}</span>
                <strong>{Math.min(100, Math.round(project.remix.progress || (submitting ? 1 : 0)))}%</strong>
              </div>
              <ProgressBar value={submitting && !busyState ? 1 : project.remix.progress} />
              <div className="remix-progress-meta">
                {refCount} 个镜头 · 约 {formatDuration(project.source.durationSec)} · 保持原片节奏
              </div>
            </div>
          </div>
          <div className="remix-progress-steps">
            <StepList steps={REMIX_STEPS} progress={submitting && !busyState ? 0 : project.remix.progress} status="running" />
          </div>
          <div className="remix-progress-tip">
            <Sparkles size={14} />
            本地模式会生成演示画面与系统配音；配置文本 / 生图 / TTS 模型后将生成更贴合主题的原创素材。
          </div>
        </div>
      ) : (
        <>
          <div className="remix-modal-body">
            <div className="brief-strip">
              <span>
                参考蓝图 <b>{refCount}</b> 镜 · <b>{roles.join(" → ") || "—"}</b>
              </span>
              <span>{formatDuration(project.source.durationSec)}</span>
            </div>

            {(error || (failed && project.remix.error)) && (
              <div className="form-error">
                <AlertTriangle size={15} />
                <div>
                  <strong>生成失败</strong>
                  <span>{error ?? project.remix.error}</span>
                </div>
              </div>
            )}
            {willOverwrite && (
              <div className="form-notice">
                重新生成会覆盖当前成片里的手动修改；参考蓝图不受影响。只想改某一镜？关掉这个窗口，在右侧「重新生成本镜」。
              </div>
            )}

            <div className="form-grid">
              <label className="field span-2">
                <span className="field-label">
                  主题 / 产品 <em className="required">*</em>
                </span>
                <input
                  type="text"
                  value={brief.topic}
                  onChange={(e) => update({ topic: e.target.value })}
                  placeholder="例如：给自由职业者的记账 App、城市骑行路线、猫粮测评..."
                  autoFocus
                />
              </label>
              <label className="field">
                <span className="field-label">目标人群</span>
                <input
                  type="text"
                  value={brief.audience}
                  onChange={(e) => update({ audience: e.target.value })}
                  placeholder="例如：刚起号的个人创作者"
                />
              </label>
              <label className="field">
                <span className="field-label">语气风格</span>
                <input
                  type="text"
                  value={brief.tone}
                  list="tone-presets"
                  onChange={(e) => update({ tone: e.target.value })}
                  placeholder="干脆、有冲击力"
                />
                <datalist id="tone-presets">
                  {TONE_PRESETS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </label>
              <label className="field span-2">
                <span className="field-label">
                  核心卖点
                  <span className="field-hint">每行一个；本地模板取前几条，AI 会据此重写</span>
                </span>
                <textarea
                  rows={3}
                  value={brief.sellingPoints}
                  onChange={(e) => update({ sellingPoints: e.target.value })}
                  placeholder={"一键拆解爆款节奏\n把结构改写成原创脚本\n导出可继续编辑的工程"}
                />
              </label>
              <label className="field span-2">
                <span className="field-label">
                  结尾行动引导（CTA）
                  <span className="field-hint">只给一个动作，越具体越好</span>
                </span>
                <input
                  type="text"
                  value={brief.cta}
                  onChange={(e) => update({ cta: e.target.value })}
                  placeholder="关注我，了解更多"
                />
              </label>
            </div>

            <div className="mode-section">
              <div className="field-label">生成方式</div>
              <div className="mode-cards">
                <button
                  type="button"
                  className={cx("mode-card", mode === "local" && "active")}
                  onClick={() => setMode("local")}
                >
                  <span className="mode-card-top">
                    <span className="mode-icon local">
                      <Cpu size={17} />
                    </span>
                    <span className="mode-name">本地模板</span>
                    <span className="mode-tag">离线可用</span>
                    {mode === "local" && <Check size={16} className="mode-check" />}
                  </span>
                  <span className="mode-desc">按角色与时长套用原创文案模板，生成演示画面与系统配音（若本机可用）。不需要任何 API Key。</span>
                </button>
                <button
                  type="button"
                  className={cx("mode-card", mode === "ai" && "active", !llmReady && "disabled")}
                  onClick={() => {
                    if (llmReady) setMode("ai");
                    else onShowProviders();
                  }}
                  title={llmReady ? "" : "未配置文本模型，点击查看配置方法"}
                >
                  <span className="mode-card-top">
                    <span className="mode-icon ai">
                      {llmReady ? <ProviderIcon providerId={health?.providers.llm.providerId} size={20} /> : <Sparkles size={17} />}
                    </span>
                    <span className="mode-name">AI 生成</span>
                    <span className={cx("mode-tag", llmReady && "on")}>{llmReady ? health?.providers.llm.model : "未连接"}</span>
                    {mode === "ai" && <Check size={16} className="mode-check" />}
                  </span>
                  <span className="mode-desc">
                    {llmReady
                      ? "用文本模型逐镜重写标题、口播与画面提示词；已配置生图 / TTS 时同步生成对应素材，失败自动回退。"
                      : "配置任意 OpenAI 兼容的文本 / 视觉模型即可启用。点击查看 .env 配置方法。"}
                  </span>
                </button>
              </div>
              <div className="capability-row">
                <span>
                  <ImageIcon size={13} /> 画面：{health?.providers.image.enabled ? `AI 生图 · ${health.providers.image.model}` : "本地演示画面"}
                </span>
                <span>
                  <Mic size={13} /> 配音：{health?.providers.tts.enabled ? `模型 TTS · ${health.providers.tts.model}` : health?.providers.localTts.available ? "系统语音（本地）" : "无配音"}
                </span>
                <span>
                  <AudioLines size={13} /> 口播识别：{health?.providers.asr.enabled ? `已配置 · ${health.providers.asr.model}` : "未配置（上传时可粘贴参考文案）"}
                </span>
              </div>
            </div>
          </div>

          <div className="modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              先看拆解蓝图
            </button>
            <div className="modal-foot-right">
              <span className="foot-note">生成后可逐镜精修 · 所有内容都会保存为可编辑工程</span>
              <button type="button" className="btn btn-primary btn-lg" onClick={submit} disabled={busy}>
                {submitting ? <span className="btn-spinner" /> : <Wand2 size={17} />}
                {failed ? "重新生成" : willOverwrite ? "重新生成新版" : "生成我的版本"}
                {!submitting && <ArrowRight size={16} />}
              </button>
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
