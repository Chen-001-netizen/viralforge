import React, { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Clock3,
  Info,
  Layers,
  Play,
  Scissors,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { Project } from "../../../shared/types.ts";
import {
  ROLE_META,
  TRANSCRIPT_SOURCE_LABELS,
  aspectLabel,
  aspectValue,
  formatTime,
  pacingLabel,
  pad2,
} from "../../../shared/meta.ts";
import { mediaUrl } from "../api";
import { RoleChip, cx } from "./ui";

export function BlueprintView({
  project,
  onRemixClick,
  onSwitchToRemix,
}: {
  project: Project;
  onRemixClick: () => void;
  onSwitchToRemix?: () => void;
}) {
  const a = project.analysis;
  const refBeats = project.reference.beats;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const ar = aspectValue(project.source.aspect, project.source.width, project.source.height);
  const portrait = ar <= 1;
  const total = project.source.durationSec;
  const hasRemix = project.remix.status === "done";

  const transcript = useMemo(() => {
    const original = (a.originalText ?? "").trim();
    if (original) return original;
    return refBeats
      .map((b) => b.originalText)
      .filter(Boolean)
      .join("\n");
  }, [a.originalText, refBeats]);

  const jumpTo = (index: number) => {
    const beat = refBeats[index];
    if (!beat) return;
    setActiveIndex(index);
    const video = videoRef.current;
    if (video) {
      try {
        video.currentTime = beat.startSec + 0.02;
      } catch {
        /* ignore */
      }
    }
  };

  return (
    <div className="blueprint">
      <div className="bp-hero">
        <div className="bp-hero-copy">
          <div className="eyebrow">
            <span className="eyebrow-dot" /> STEP 01 · 拆解蓝图
          </div>
          <h2 className="bp-title">
            这条视频，
            <br />
            <em>为什么能留住人？</em>
          </h2>
          <p className="bp-lead">
            先看骨架，再谈创作。我们把镜头切换、节奏起伏与叙事角色拆成一份可读的蓝图——接下来要做的，是把它换成你的内容。
          </p>
          <div className="chip-row">
            <span className="meta-chip">
              <Clock3 size={13} /> {formatTime(total)}
            </span>
            <span className="meta-chip">
              <Scissors size={13} /> {refBeats.length} 个镜头
            </span>
            <span className="meta-chip">
              <Layers size={13} /> {aspectLabel(project.source.aspect)} · {project.source.width}×{project.source.height}
            </span>
            <span className="meta-chip">
              <AudioLines size={13} /> {project.source.hasAudio ? "含音频" : "无音频"}
            </span>
          </div>
          <div className="bp-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onRemixClick}>
              <Wand2 size={17} /> 用这个蓝图，焕新成我的版本 <ArrowRight size={16} />
            </button>
            {hasRemix && onSwitchToRemix && (
              <button type="button" className="btn btn-ghost btn-lg" onClick={onSwitchToRemix}>
                回到成片工程
              </button>
            )}
          </div>
          <div className="bp-disclaimer">
            <Info size={13} />
            {a.usedLLM
              ? "画面语义由视觉模型拆解，角色与节奏可在后续步骤继续调整。"
              : "当前为本地拆解：镜头切分、节奏与主色来自信号分析，画面语义未解析；配置视觉模型后可获得逐镜解读。"}
          </div>
        </div>

        <div className="bp-video-col">
          <div className={cx("bp-video-wrap", portrait ? "portrait" : "landscape")} style={{ aspectRatio: String(ar) }}>
            <video
              ref={videoRef}
              src={mediaUrl(project.id, project.source.videoPath, project.source.createdAt)}
              poster={refBeats[0] ? mediaUrl(project.id, refBeats[0].keyframe, project.updatedAt) : undefined}
              controls
              playsInline
              preload="metadata"
            />
            <span className="bp-video-label">
              <Play size={11} fill="currentColor" /> 参考原片 · {project.source.name}
            </span>
          </div>
        </div>
      </div>

      <div className="bp-grid">
        <div className="bp-main">
          <div className="bp-note-grid">
            <div className="bp-note">
              <div className="bp-note-head">
                <span>结构摘要</span>
                <span className={cx("ai-badge", a.usedLLM && "ai")}>
                  <Sparkles size={11} /> {a.usedLLM ? "AI 视觉拆解" : "本地启发式拆解"}
                </span>
              </div>
              <p>{a.summary ?? "—"}</p>
            </div>
            <div className="bp-note">
              <div className="bp-note-head">
                <span>钩子与节奏</span>
                <span className="ai-badge plain">{pacingLabel(a.pacing)} · 平均 {(a.avgShotSec ?? 0).toFixed(1)}s</span>
              </div>
              <p>{a.hookAnalysis ?? "—"}</p>
            </div>
          </div>

          <div className="bp-section">
            <div className="bp-section-head">
              <h3>节奏曲线</h3>
              <span>柱高 = 该镜头的相对音频能量 · 柱宽 = 时长占比 · 点击定位原片</span>
            </div>
            <div className="rhythm-chart">
              {refBeats.map((beat, i) => {
                const color = ROLE_META[beat.role].color;
                const dur = beat.endSec - beat.startSec;
                const energy = Math.min(1, Math.max(0.16, beat.energy ?? 0.35));
                return (
                  <button
                    key={beat.id}
                    type="button"
                    className={cx("rhythm-col", activeIndex === i && "active")}
                    style={{ flexGrow: dur, flexBasis: 0, ["--role" as any]: color }}
                    onClick={() => jumpTo(i)}
                    title={`${ROLE_META[beat.role].label} · ${dur.toFixed(1)}s · 能量 ${(energy * 100).toFixed(0)}%`}
                  >
                    <span className="rhythm-dur">{dur.toFixed(1)}s</span>
                    <span className="rhythm-track">
                      <span className="rhythm-bar" style={{ height: `${Math.round(24 + energy * 76)}%`, background: `linear-gradient(180deg, ${color}, ${color}55)` }}>
                        <i />
                      </span>
                    </span>
                    <span className="rhythm-role">{ROLE_META[beat.role].label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bp-section">
            <div className="bp-section-head">
              <h3>逐镜拆解</h3>
              <span>{refBeats.length} 个镜头 · 角色来自位置启发式{a.usedLLM ? " + 视觉模型" : ""}</span>
            </div>
            <div className="ref-list">
              {refBeats.map((beat, i) => {
                const color = ROLE_META[beat.role].color;
                return (
                  <article
                    key={beat.id}
                    className={cx("ref-card", activeIndex === i && "active")}
                    style={{ ["--role" as any]: color }}
                    onClick={() => jumpTo(i)}
                  >
                    <div className="ref-thumb">
                      <img src={mediaUrl(project.id, beat.keyframe, `${project.id}-${beat.id}-${project.updatedAt.slice(0, 10)}`)} alt="" loading="lazy" draggable={false} />
                      <span className="ref-thumb-index">{pad2(i + 1)}</span>
                      <span className="ref-thumb-dur">{(beat.endSec - beat.startSec).toFixed(2)}s</span>
                    </div>
                    <div className="ref-body">
                      <div className="ref-head">
                        <RoleChip role={beat.role} />
                        <span className="ref-time">
                          {formatTime(beat.startSec)} → {formatTime(beat.endSec)}
                        </span>
                        {beat.visualStyle && <span className="ref-style">{beat.visualStyle}</span>}
                      </div>
                      <p className="ref-desc">{beat.description}</p>
                      {beat.originalText ? (
                        <blockquote className="ref-quote">“{beat.originalText}”</blockquote>
                      ) : (
                        <div className="ref-no-text">未识别到口播文案（可上传时粘贴参考文案，或配置 ASR）</div>
                      )}
                      {beat.onScreenText && <div className="ref-os">画面文字：{beat.onScreenText}</div>}
                      <div className="ref-foot">
                        <span className="ref-palette">
                          {beat.palette.slice(0, 4).map((c) => (
                            <i key={c} style={{ background: c }} title={c} />
                          ))}
                        </span>
                        <span className="ref-role-reason">{beat.roleReason}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>

        <aside className="bp-aside">
          <div className="bp-side-card">
            <h4>风格标签</h4>
            <div className="tag-cloud">
              {a.styleTags.map((tag) => (
                <span key={tag} className="tag-chip">
                  {tag}
                </span>
              ))}
            </div>
            <h4>主色板</h4>
            <div className="palette-row">
              {(a.dominantColors.length ? a.dominantColors : ["#ff5c35", "#8b7cff", "#d8ff4f", "#4dd6c1"]).map((c) => (
                <span key={c} className="palette-swatch" title={c}>
                  <i style={{ background: c }} />
                  <code>{c}</code>
                </span>
              ))}
            </div>
          </div>

          <div className="bp-side-card">
            <div className="bp-side-head">
              <h4>{a.usedASR ? "语音识别文案" : "口播 / 字幕原文"}</h4>
              <span className="mini-badge">{TRANSCRIPT_SOURCE_LABELS[a.transcriptSource ?? "none"] ?? "未识别"}</span>
            </div>
            {transcript ? (
              <pre className="transcript-box">{transcript}</pre>
            ) : (
              <p className="bp-side-empty">
                还没有拿到参考视频的口播文案。你可以在上传时粘贴，或配置语音识别模型（REPLICA_ASR_*）后重新拆解；不影响先做结构与画面焕新。
              </p>
            )}
          </div>

          {a.warnings.length > 0 && (
            <div className="bp-side-card warnings">
              <h4>拆解备注</h4>
              <ul>
                {a.warnings.slice(0, 4).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <div className="bp-bottom-cta">
        <div>
          <div className="bp-bottom-title">结构已经看清，接下来换你的内容。</div>
          <div className="bp-bottom-sub">保留节奏骨架，重写每一镜的文案与画面。生成后可逐镜精修，再导出可编辑工程。</div>
        </div>
        <button type="button" className="btn btn-primary btn-lg" onClick={onRemixClick}>
          <Wand2 size={17} /> 开始焕新 <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
