import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  LoaderCircle,
  Mic,
  RefreshCw,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import type { HealthInfo, Motion, Project, RemixBeat } from "../../../shared/types.ts";
import { MOTION_LABELS, ROLE_META, ROLE_ORDER, pad2 } from "../../../shared/meta.ts";
import { mediaUrl } from "../api";
import { RoleChip, cx } from "./ui";

export interface BeatInspectorProps {
  project: Project;
  beat: RemixBeat;
  index: number;
  total: number;
  health: HealthInfo | null;
  disabled: boolean;
  regen: { beatId: string; stage: string; progress: number } | null;
  onEdit: (patch: Partial<RemixBeat>, opts?: { durationChanged?: boolean }) => void;
  onMove: (dir: -1 | 1) => void;
  onRegenerate: (rewriteCopy: boolean, instruction: string) => void;
  onUpload: (file: File) => void;
}

function charLen(text: string): number {
  return Array.from(text ?? "").length;
}

function providerLabel(provider: string | undefined): string {
  if (!provider) return "未知";
  if (provider === "local-demo") return "本地演示画面";
  if (provider === "upload") return "上传素材";
  if (provider === "local-synth") return "本地合成节拍";
  return provider;
}

function DurationField({
  value,
  disabled,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(value.toFixed(1));
  useEffect(() => {
    setDraft(value.toFixed(1));
  }, [value]);
  const commit = () => {
    const n = Number(draft);
    if (!Number.isFinite(n)) {
      setDraft(value.toFixed(1));
      return;
    }
    const clamped = Math.min(30, Math.max(0.4, Math.round(n * 10) / 10));
    setDraft(clamped.toFixed(1));
    if (Math.abs(clamped - value) > 0.001) onCommit(clamped);
  };
  return (
    <div className="duration-input">
      <input
        type="number"
        min={0.4}
        max={30}
        step={0.1}
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        aria-label="本镜时长（秒）"
      />
      <span>秒</span>
    </div>
  );
}

export function BeatInspector({
  project,
  beat,
  index,
  total,
  health,
  disabled,
  regen,
  onEdit,
  onMove,
  onRegenerate,
  onUpload,
}: BeatInspectorProps) {
  const [instruction, setInstruction] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const beatIdRef = useRef(beat.id);
  useEffect(() => {
    if (beatIdRef.current !== beat.id) {
      beatIdRef.current = beat.id;
      setInstruction("");
    }
  }, [beat.id]);

  const regenActive = regen?.beatId === beat.id;
  const llmReady = Boolean(health?.providers.llm.enabled);
  const duration = beat.endSec - beat.startSec;
  const voiceStale = Boolean(beat.voice && beat.voice.forText !== beat.narration);
  const voiceOverflow = Boolean(beat.voice?.durationSec && beat.voice.durationSec > duration + 0.08);
  const narrationLimit = Math.max(7, Math.floor(duration * 4.6));
  const busy = disabled || regenActive;
  const fieldDisabled = busy;

  return (
    <div className="inspector">
      <div className="inspector-head">
        <div>
          <div className="inspector-eyebrow">SHOT {pad2(index + 1)} / {pad2(total)}</div>
          <div className="inspector-title">
            属性 <RoleChip role={beat.role} />
          </div>
        </div>
        <div className="inspector-move">
          <button type="button" className="icon-btn" onClick={() => onMove(-1)} disabled={busy || index === 0} title="上移镜头" aria-label="上移镜头">
            <ChevronUp size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => onMove(1)} disabled={busy || index === total - 1} title="下移镜头" aria-label="下移镜头">
            <ChevronDown size={16} />
          </button>
        </div>
      </div>

      <div className="inspector-scroll">
        {/*
          Asset preview
        */}
        <div className="asset-card">
          <div className="asset-thumb">
            {beat.asset ? (
              <img src={mediaUrl(project.id, beat.asset.path, beat.asset.updatedAt)} alt="" draggable={false} />
            ) : (
              <ImageIcon size={18} />
            )}
          </div>
          <div className="asset-meta">
            <div className="asset-provider">{providerLabel(beat.asset?.provider)}</div>
            <div className="asset-note">
              {beat.asset?.provider === "local-demo"
                ? "演示画面 · 可替换为你的图片或 AI 生图"
                : beat.asset?.provider === "upload"
                  ? "已上传的替换素材"
                  : "由模型生成，可重新生成本镜"}
            </div>
            <button type="button" className="btn btn-tiny btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={13} /> 上传替换
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUpload(file);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        <div className="insp-section">
          <div className="insp-section-title">镜头定位</div>
          <div className="field-row">
            <label className="field">
              <span className="field-label">角色</span>
              <select
                value={beat.role}
                disabled={fieldDisabled}
                onChange={(e) => onEdit({ role: e.target.value as RemixBeat["role"] })}
              >
                {ROLE_ORDER.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_META[role].label} · {ROLE_META[role].en}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">时长</span>
              <DurationField value={duration} disabled={fieldDisabled} onCommit={(n) => onEdit({ durationSec: n } as any, { durationChanged: true })} />
            </label>
          </div>
          <p className="field-help">{ROLE_META[beat.role].hint}。修改时长会自动顺延后续镜头。</p>
        </div>

        <div className="insp-section">
          <div className="insp-section-title">屏幕文案</div>
          <label className="field">
            <span className="field-label">
              大字标题
              <span className="field-count">{charLen(beat.headline)} 字</span>
            </span>
            <textarea
              rows={2}
              value={beat.headline}
              disabled={fieldDisabled}
              onChange={(e) => onEdit({ headline: e.target.value })}
              placeholder="大字标题，可用换行控制节奏"
            />
          </label>
          <label className="field">
            <span className="field-label">
              副标题
              <span className="field-count">{charLen(beat.subtitle)} 字</span>
            </span>
            <input
              type="text"
              value={beat.subtitle}
              disabled={fieldDisabled}
              onChange={(e) => onEdit({ subtitle: e.target.value })}
              placeholder="补充说明，可留空"
            />
          </label>
          <label className="field">
            <span className="field-label">
              口播文案
              <span className={cx("field-count", charLen(beat.narration) > narrationLimit && "over")}>
                {charLen(beat.narration)} / 建议 ≤ {narrationLimit} 字
              </span>
            </span>
            <textarea
              rows={3}
              value={beat.narration}
              disabled={fieldDisabled}
              onChange={(e) => onEdit({ narration: e.target.value })}
              placeholder="配音会朗读这段文字"
            />
          </label>
          {voiceStale && (
            <div className="inline-warning">
              <AlertTriangle size={14} /> 文案已修改，配音仍是旧版本。点下方「重新生成本镜」同步。
            </div>
          )}
          {voiceOverflow && !voiceStale && (
            <div className="inline-warning">
              <AlertTriangle size={14} /> 配音 {beat.voice?.durationSec?.toFixed(1)} 秒，长于镜头时长，可能被截断。
            </div>
          )}
          <div className="voice-line">
            <Mic size={14} />
            {beat.voice ? (
              <span>
                {beat.voice.provider} · {beat.voice.durationSec?.toFixed(1) ?? "?"}s
              </span>
            ) : (
              <span className="muted">本镜暂无配音</span>
            )}
          </div>
        </div>

        <div className="insp-section">
          <div className="insp-section-title">画面与动效</div>
          <div className="field-row">
            <label className="field">
              <span className="field-label">镜头运动</span>
              <select
                value={beat.motion}
                disabled={fieldDisabled}
                onChange={(e) => onEdit({ motion: e.target.value as Motion })}
              >
                {(Object.keys(MOTION_LABELS) as Motion[]).map((m) => (
                  <option key={m} value={m}>
                    {MOTION_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">强调色</span>
              <span className="color-field">
                <input
                  type="color"
                  value={beat.accent}
                  disabled={fieldDisabled}
                  onChange={(e) => onEdit({ accent: e.target.value })}
                  aria-label="强调色"
                />
                <code>{beat.accent}</code>
              </span>
            </label>
          </div>
          <label className="field">
            <span className="field-label">画面提示词</span>
            <textarea
              rows={4}
              value={beat.visualPrompt}
              disabled={fieldDisabled}
              onChange={(e) => onEdit({ visualPrompt: e.target.value })}
              placeholder="描述背景画面的主体、场景、光线与色调"
            />
          </label>
          <label className="field">
            <span className="field-label">导演说明</span>
            <textarea
              rows={2}
              value={beat.description}
              disabled={fieldDisabled}
              onChange={(e) => onEdit({ description: e.target.value })}
              placeholder="这一镜的作用与构图意图"
            />
          </label>
        </div>

        <div className="insp-section regen-section">
          <div className="insp-section-title">重新生成</div>
          {llmReady && (
            <input
              type="text"
              className="instruction-input"
              value={instruction}
              disabled={busy}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="改写要求（可选）：更口语、更有冲突..."
            />
          )}
          <div className="regen-actions">
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => onRegenerate(false, instruction)}
              disabled={busy}
              title="按当前文案重新生成画面与配音"
            >
              {regenActive ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
              {regenActive ? "生成中…" : "重新生成本镜"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onRegenerate(true, instruction)}
              disabled={busy || !llmReady}
              title={llmReady ? "让文本模型改写本镜的标题、口播与提示词" : "未配置文本模型（REPLICA_LLM_*）"}
            >
              <Wand2 size={14} /> AI 改写
            </button>
          </div>
          {regenActive && regen && (
            <div className="regen-progress">
              <div className="regen-progress-head">
                <span>{regen.stage || "生成中"}</span>
                <span>{Math.round(regen.progress)}%</span>
              </div>
              <div className="progress progress-accent">
                <div className="progress-fill" style={{ width: `${Math.max(3, Math.min(100, regen.progress))}%` }} />
              </div>
            </div>
          )}
          {!llmReady && (
            <p className="field-help">
              <Sparkles size={12} /> 配置文本模型后，可让 AI 按你的要求改写任意一个镜头。
            </p>
          )}
          <p className="field-help">「重新生成本镜」会用当前文案重绘背景并重配口播；修改文案后记得点一下。</p>
        </div>
      </div>
    </div>
  );
}
