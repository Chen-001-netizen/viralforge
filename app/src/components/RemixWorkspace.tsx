import React, { useMemo } from "react";
import {
  Film,
  Image as ImageIcon,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Type,
} from "lucide-react";
import type { BeatJobState, HealthInfo, Project, RemixBeat } from "../../../shared/types.ts";
import {
  ROLE_META,
  aspectLabel,
  aspectValue,
  beatAt,
  formatTime,
  isPreviewFresh,
  pad2,
  timelineEnd,
} from "../../../shared/meta.ts";
import { usePlayer } from "../hooks/usePlayer.ts";
import { mediaUrl } from "../api";
import { BeatInspector } from "./BeatInspector";
import { cx } from "./ui";

export interface RemixWorkspaceProps {
  project: Project;
  health: HealthInfo | null;
  selectedBeatId: string | null;
  onSelectBeat: (id: string) => void;
  disabled: boolean;
  regen: BeatJobState | null;
  onEditBeat: (id: string, patch: Partial<RemixBeat> & { durationSec?: number }) => void;
  onMoveBeat: (id: string, dir: -1 | 1) => void;
  onRegenerateBeat: (id: string, rewriteCopy: boolean, instruction: string) => void;
  onGeneratePreviewBeat: (id: string) => void;
  onUploadAsset: (id: string, file: File) => void;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - clamp01(x), 3);
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function waveHeights(seedText: string, count = 18): number[] {
  let x = hashString(seedText);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out.push(0.22 + (x / 4294967296) * 0.78);
  }
  return out;
}

function motionStyle(motion: RemixBeat["motion"], progress: number): React.CSSProperties {
  switch (motion) {
    case "zoom-in":
      return { transform: `scale(${1.02 + 0.08 * progress})` };
    case "zoom-out":
      return { transform: `scale(${1.1 - 0.08 * progress})` };
    case "pan-left":
      return { transform: `scale(1.08) translateX(${2 - 4 * progress}%)` };
    case "pan-right":
      return { transform: `scale(1.08) translateX(${-2 + 4 * progress}%)` };
    default:
      return { transform: "scale(1.02)" };
  }
}

function formatNow(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
}

export function RemixWorkspace({
  project,
  health,
  selectedBeatId,
  onSelectBeat,
  disabled,
  regen,
  onEditBeat,
  onMoveBeat,
  onRegenerateBeat,
  onGeneratePreviewBeat,
  onUploadAsset,
}: RemixWorkspaceProps) {
  const beats = project.remix.beats;
  const duration = timelineEnd(beats);
  const player = usePlayer(project.id, beats, project.remix.bgm);
  const selected = beats.find((b) => b.id === selectedBeatId) ?? beats[0];
  const selectedIndex = selected ? beats.findIndex((b) => b.id === selected.id) : -1;
  const currentBeat = beatAt(beats, player.t) ?? beats[0];
  const currentIndex = currentBeat ? beats.findIndex((b) => b.id === currentBeat.id) : 0;
  const ar = aspectValue(project.source.aspect, project.source.width, project.source.height);
  const portrait = ar <= 1;
  const localT = currentBeat ? Math.max(0, player.t - currentBeat.startSec) : 0;
  const beatDur = currentBeat ? Math.max(0.01, currentBeat.endSec - currentBeat.startSec) : 1;
  const progress = clamp01(localT / beatDur);
  const reveal = player.playing ? easeOutCubic(clamp01(localT / 0.3)) : 1;
  const subReveal = player.playing ? easeOutCubic(clamp01((localT - 0.12) / 0.36)) : 1;

  const ticks = useMemo(() => {
    if (!duration) return [];
    const step = duration <= 18 ? 2 : duration <= 42 ? 5 : duration <= 90 ? 10 : 20;
    const out: number[] = [];
    for (let t = 0; t <= duration + 0.001; t += step) out.push(Math.min(t, duration));
    return out;
  }, [duration]);

  const seekFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const ratio = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
    const target = ratio * duration;
    player.seek(target);
    const found = beatAt(beats, target);
    if (found) onSelectBeat(found.id);
  };

  const goPrev = () => {
    if (!currentBeat) return;
    if (localT > 0.8 || currentIndex === 0) player.seek(currentBeat.startSec);
    else player.seek(beats[currentIndex - 1].startSec);
  };
  const goNext = () => {
    if (currentIndex < beats.length - 1) player.seek(beats[currentIndex + 1].startSec);
    else player.seek(duration);
  };

  const previewFresh = isPreviewFresh(project);
  const renderRunning = project.render.status === "running";

  if (!selected || !currentBeat) {
    return (
      <div className="workspace-empty panel">
        <ImageIcon size={22} />
        <p>还没有生成分镜。请先点「焕新设置」生成你的版本。</p>
      </div>
    );
  }

  return (
    <div className="workspace">
      {/* ---------------- Beat rail ---------------- */}
      <aside className="beats-panel panel">
        <div className="rail-head">
          <div>
            <div className="rail-eyebrow">STORYBOARD</div>
            <div className="rail-title">分镜节拍</div>
          </div>
          <span className="rail-count">{pad2(beats.length)}</span>
        </div>
        <div className="beats-list">
          {beats.map((beat, i) => (
            <button
              key={beat.id}
              type="button"
              className={cx("beat-item", selected.id === beat.id && "selected", currentBeat.id === beat.id && "playing")}
              style={{ ["--role" as any]: ROLE_META[beat.role].color }}
              onClick={() => {
                onSelectBeat(beat.id);
                player.seek(beat.startSec);
              }}
            >
              <span className="beat-thumb">
                {beat.asset ? (
                  <img src={mediaUrl(project.id, beat.asset.path, beat.asset.updatedAt)} alt="" loading="lazy" draggable={false} />
                ) : null}
                <em>{pad2(i + 1)}</em>
              </span>
              <span className="beat-info">
                <span className="beat-meta">
                  <span className="beat-role">{ROLE_META[beat.role].label}</span>
                  <span className="beat-duration">{(beat.endSec - beat.startSec).toFixed(1)}s</span>
                </span>
                <span className="beat-title">{beat.headline.replace(/\n/g, " ")}</span>
                <span className="beat-sub">{beat.subtitle || "—"}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="rail-foot">
          点选节拍，在右侧直接改文案、时长或重绘此镜。修改会自动保存。
        </div>
      </aside>

      {/* ---------------- Center: stage + timeline ---------------- */}
      <section className="center-col">
        <div className="stage-panel panel">
          <div className="stage-head">
            <span>STUDIO PREVIEW · {aspectLabel(project.source.aspect)}</span>
            <span className="stage-head-right">
              <span className="stage-time">
                {formatTime(player.t)} <em>/ {formatTime(duration)}</em>
              </span>
              <i className={cx("live-dot", player.playing && "on")} /> {player.playing ? "PLAYING" : "PAUSED"}
            </span>
          </div>
          <div className="stage-inner">
            <div className="stage-side stage-side-left" aria-hidden="true">
              <span className="stage-ghost-num">{pad2(currentIndex + 1)}</span>
              <span className="stage-ghost-role">{ROLE_META[currentBeat.role].en}</span>
              <span className="stage-ghost-line" style={{ background: currentBeat.accent }} />
            </div>
            <div className="stage-side stage-side-right" aria-hidden="true">
              <div className="stage-stat">
                <span>镜长</span>
                <strong>{beatDur.toFixed(1)}s</strong>
              </div>
              <div className="stage-stat">
                <span>运动</span>
                <strong>{{ "zoom-in": "缓推", "zoom-out": "缓拉", "pan-left": "左摇", "pan-right": "右摇", static: "静止" }[currentBeat.motion]}</strong>
              </div>
              <div className="stage-stat">
                <span>口播</span>
                <strong>{currentBeat.voice ? "已生成" : "无"}</strong>
              </div>
            </div>
            <div
              className={cx("preview-wrap", portrait ? "portrait" : "landscape")}
              style={{ aspectRatio: String(ar) }}
            >
              <div className="preview-frame" style={{ ["--accent" as any]: currentBeat.accent }}>
                {currentBeat.asset ? (
                  <img
                    className="preview-bg"
                    src={mediaUrl(project.id, currentBeat.asset.path, currentBeat.asset.updatedAt)}
                    alt=""
                    draggable={false}
                    style={{ ...motionStyle(currentBeat.motion, progress), transformOrigin: "50% 50%" }}
                  />
                ) : (
                  <div className="preview-bg preview-bg-empty" />
                )}
                <div className="preview-shade" />
                <div className="preview-chip">
                  <i style={{ background: currentBeat.accent }} />
                  {pad2(currentIndex + 1)} / {pad2(beats.length)} · {ROLE_META[currentBeat.role].label}
                </div>
                <div className="preview-wordmark">VIRALFORGE</div>
                <div className="preview-content">
                  <div className="preview-reveal" style={{ opacity: reveal, transform: `translateY(${(1 - reveal) * 12}px)` }}>
                    <div className="preview-accent" style={{ background: currentBeat.accent }} />
                    <div className="preview-headline">{currentBeat.headline || " "}</div>
                  </div>
                  {currentBeat.subtitle ? (
                    <div
                      className="preview-sub"
                      style={{ opacity: subReveal, transform: `translateY(${(1 - subReveal) * 8}px)` }}
                    >
                      <i style={{ background: currentBeat.accent }} />
                      <span>{currentBeat.subtitle}</span>
                    </div>
                  ) : null}
                </div>
                <div className="preview-footer">
                  <span>YOUR VERSION / EDITABLE PROJECT</span>
                  <span>
                    {pad2(currentIndex + 1)} / {pad2(beats.length)}
                  </span>
                </div>
                <div className="preview-controls" role="group" aria-label="预览播放控制">
                  <button type="button" className="preview-skip" onClick={goPrev} title="上一镜" aria-label="上一镜">
                    <SkipBack size={14} />
                  </button>
                  <button
                    type="button"
                    className="preview-play"
                    onClick={player.toggle}
                    title={player.playing ? "暂停预览" : "播放预览"}
                    aria-label={player.playing ? "暂停预览" : "播放预览"}
                  >
                    {player.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                  </button>
                  <button type="button" className="preview-skip" onClick={goNext} title="下一镜" aria-label="下一镜">
                    <SkipForward size={14} />
                  </button>
                </div>
                <input
                  type="range"
                  className="preview-progress"
                  min={0}
                  max={Math.max(0.01, duration)}
                  step={0.01}
                  value={Math.min(player.t, duration)}
                  onChange={(e) => player.seek(Number(e.target.value))}
                  aria-label="预览进度"
                  title="拖动调整预览进度"
                  style={{ ["--fill" as any]: `${duration ? (player.t / duration) * 100 : 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="timeline-panel panel">
          <div className="timeline-head">
            <span className="timeline-title">
              <Film size={14} /> 时间线
            </span>
            <span className={cx("timeline-status", renderRunning && "working", previewFresh && "ok")}>
              {renderRunning
                ? `正在渲染 ${Math.round(project.render.progress)}%`
                : previewFresh
                  ? "预览已生成"
                  : "预览待更新"}
            </span>
          </div>
          <div className="timeline-grid">
            <div className="tl-gutter">
              <div className="tl-corner">TRACKS</div>
              <div className="tl-gutter-row" style={{ height: 52 }}>
                <Film size={12} /> 画面
              </div>
              <div className="tl-gutter-row" style={{ height: 28 }}>
                <Type size={12} /> 字幕
              </div>
              <div className="tl-gutter-row" style={{ height: 34 }}>
                <Music2 size={12} /> 口播
              </div>
              <div className="tl-gutter-row" style={{ height: 24 }}>
                <Music2 size={12} /> BGM
              </div>
            </div>
            <div className="tl-main">
              <div className="tl-ruler" onPointerDown={seekFromPointer}>
                {ticks.map((t, i) => (
                  <span
                    key={t}
                    className={cx("tl-tick", i === 0 && "first", i === ticks.length - 1 && "last")}
                    style={{ left: `${duration ? (t / duration) * 100 : 0}%` }}
                  >
                    {formatNow(t)}
                  </span>
                ))}
              </div>
              <div className="tl-lane tl-video" style={{ height: 52 }} onPointerDown={seekFromPointer}>
                {beats.map((beat, i) => (
                  <button
                    key={beat.id}
                    type="button"
                    className={cx("tl-block tl-video-block", selected.id === beat.id && "selected")}
                    style={{
                      left: `${(beat.startSec / duration) * 100}%`,
                      width: `${((beat.endSec - beat.startSec) / duration) * 100}%`,
                      ["--accent" as any]: beat.accent,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectBeat(beat.id);
                      player.seek(beat.startSec);
                    }}
                    title={beat.headline.replace(/\n/g, " ")}
                  >
                    {beat.asset ? (
                      <img src={mediaUrl(project.id, beat.asset.path, beat.asset.updatedAt)} alt="" draggable={false} />
                    ) : null}
                    <span className="tl-block-shade" />
                    <span className="tl-block-label">
                      <b>{pad2(i + 1)}</b>
                      {beat.headline.replace(/\n/g, " ")}
                    </span>
                  </button>
                ))}
              </div>
              <div className="tl-lane tl-text" style={{ height: 28 }} onPointerDown={seekFromPointer}>
                {beats.map((beat) => (
                  <button
                    key={beat.id}
                    type="button"
                    className={cx("tl-block tl-text-block", selected.id === beat.id && "selected")}
                    style={{
                      left: `${(beat.startSec / duration) * 100}%`,
                      width: `${((beat.endSec - beat.startSec) / duration) * 100}%`,
                      ["--accent" as any]: beat.accent,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectBeat(beat.id);
                      player.seek(beat.startSec);
                    }}
                    title={beat.headline.replace(/\n/g, " ")}
                  >
                    <span>{beat.headline.replace(/\n/g, " ")}</span>
                  </button>
                ))}
              </div>
              <div className="tl-lane tl-voice" style={{ height: 34 }} onPointerDown={seekFromPointer}>
                {beats.map((beat) => (
                  <button
                    key={beat.id}
                    type="button"
                    className={cx("tl-block tl-voice-block", !beat.voice && "empty", selected.id === beat.id && "selected")}
                    style={{
                      left: `${(beat.startSec / duration) * 100}%`,
                      width: `${((beat.endSec - beat.startSec) / duration) * 100}%`,
                      ["--accent" as any]: beat.accent,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectBeat(beat.id);
                      player.seek(beat.startSec);
                    }}
                    title={beat.voice ? `${beat.voice.provider} · ${beat.voice.durationSec?.toFixed(1)}s` : "本镜暂无配音"}
                  >
                    {beat.voice ? (
                      <span className="tl-wave">
                        {waveHeights(beat.id + beat.narration, 16).map((h, wi) => (
                          <i key={wi} style={{ height: `${Math.round(h * 100)}%` }} />
                        ))}
                      </span>
                    ) : (
                      <span className="tl-empty-label">缺配音</span>
                    )}
                  </button>
                ))}
              </div>
              <div className="tl-lane tl-bgm" style={{ height: 24 }} onPointerDown={seekFromPointer}>
                {project.remix.bgm ? (
                  <div className="tl-block tl-bgm-block" title={project.remix.bgm.moodLabel ?? "BGM"}>
                    <span>BGM · {project.remix.bgm.moodLabel ?? "本地合成节拍"}</span>
                    <em>占位，可替换</em>
                  </div>
                ) : (
                  <div className="tl-block tl-bgm-block empty">
                    <span>未添加 BGM</span>
                  </div>
                )}
              </div>
              <div className="tl-playhead" style={{ left: `${duration ? (player.t / duration) * 100 : 0}%` }} aria-hidden="true">
                <span />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Inspector ---------------- */}
      <aside className="inspector-panel panel">
        <BeatInspector
          project={project}
          beat={selected}
          index={selectedIndex}
          total={beats.length}
          health={health}
          disabled={disabled}
          regen={regen}
          onEdit={(patch, opts) => onEditBeat(selected.id, patch as Partial<RemixBeat> & { durationSec?: number })}
          onMove={(dir) => onMoveBeat(selected.id, dir)}
          onRegenerate={(rewriteCopy, instruction) => onRegenerateBeat(selected.id, rewriteCopy, instruction)}
          onGeneratePreview={() => onGeneratePreviewBeat(selected.id)}
          onUpload={(file) => onUploadAsset(selected.id, file)}
        />
      </aside>
    </div>
  );
}
