import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { timeline, type TimelineBeat } from "./timeline";

/**
 * ViralForge — editable replica composition.
 *
 * Layout is mirrored from the studio preview renderer:
 *   - background (animated with a slow zoom / pan)
 *   - role chip top-left, wordmark top-right
 *   - accent bar + big headline + subtitle card at the bottom-left
 *   - voice-over per beat, optional BGM
 *
 * Tweak typography, spacing, colours and animation freely. Everything is
 * plain React + CSS; the data lives in src/timeline.ts.
 */

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const CJK_FONT =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Micro Hei", sans-serif';
const DISPLAY_FONT = '"Bahnschrift", "DIN Alternate", "Arial Black", Impact, sans-serif';

function motionTransform(beat: TimelineBeat, progress: number): { scale: number; x: number } {
  switch (beat.motion) {
    case "zoom-in":
      return { scale: 1.02 + 0.08 * progress, x: 0 };
    case "zoom-out":
      return { scale: 1.1 - 0.08 * progress, x: 0 };
    case "pan-left":
      return { scale: 1.08, x: interpolate(progress, [0, 1], [2, -2]) };
    case "pan-right":
      return { scale: 1.08, x: interpolate(progress, [0, 1], [-2, 2]) };
    default:
      return { scale: 1.02, x: 0 };
  }
}

const BeatScene: React.FC<{ beat: TimelineBeat; index: number; total: number }> = ({ beat, index, total }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const progress = Math.min(1, frame / Math.max(1, beat.durationInFrames - 1));
  const localSec = frame / fps;
  const reveal = interpolate(localSec, [0, 0.3], [0, 1], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  const subReveal = interpolate(localSec, [0.12, 0.48], [0, 1], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });
  const { scale, x } = motionTransform(beat, progress);
  const u = Math.min(width, height) / 1080;
  const portrait = height >= width;
  const padX = width * 0.072;
  const headlineChars = Array.from(beat.headline.replace(/\n/g, "")).length;
  const headlineBase = headlineChars > 56 ? 64 : headlineChars > 36 ? 78 : 90;
  const headlineSize = Math.round(headlineBase * u * (portrait ? 1 : 0.84));
  const subSize = Math.round((portrait ? 31 : 27) * u);

  return (
    <AbsoluteFill style={{ backgroundColor: "#06060b", overflow: "hidden", fontFamily: CJK_FONT }}>
      <AbsoluteFill style={{ transform: `scale(${scale}) translateX(${x}%)`, transformOrigin: "50% 50%" }}>
        {beat.background ? (
          <Img src={staticFile(beat.background)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : null}
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(4,4,8,0.68) 0%, rgba(4,4,8,0) 26%, rgba(4,4,8,0) 40%, rgba(4,4,8,0.36) 62%, rgba(4,4,8,0.92) 100%)",
        }}
      />

      {/* Top row: role chip + wordmark */}
      <div
        style={{
          position: "absolute",
          top: height * 0.05,
          left: padX,
          right: padX,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: Math.round(12 * u),
            padding: `${Math.round(12 * u)}px ${Math.round(22 * u)}px`,
            borderRadius: 999,
            background: "rgba(6,6,11,0.62)",
            border: `${Math.max(1.5, 1.6 * u)}px solid ${beat.accent}`,
            color: "#f7f3ea",
            fontSize: Math.round(24 * u),
            fontWeight: 700,
            lineHeight: 1.2,
          }}
        >
          <span
            style={{
              width: Math.round(11 * u),
              height: Math.round(11 * u),
              borderRadius: "50%",
              background: beat.accent,
              display: "inline-block",
            }}
          />
          {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")} · {beat.roleLabel}
        </div>
        <div
          style={{
            fontFamily: DISPLAY_FONT,
            fontSize: Math.round(19 * u),
            letterSpacing: "0.05em",
            color: "rgba(255,255,255,0.7)",
          }}
        >
          VIRALFORGE
        </div>
      </div>

      {/* Headline block */}
      <div
        style={{
          position: "absolute",
          left: padX,
          right: padX,
          bottom: height * 0.095,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
        }}
      >
        <div style={{ opacity: reveal, transform: `translateY(${(1 - reveal) * Math.round(28 * u)}px)` }}>
          <div
            style={{
              width: Math.round(76 * u),
              height: Math.max(4, Math.round(7 * u)),
              borderRadius: 999,
              background: beat.accent,
              marginBottom: Math.round(20 * u),
            }}
          />
          <div
            style={{
              color: "#f7f3ea",
              fontSize: headlineSize,
              lineHeight: 1.15,
              fontWeight: 800,
              letterSpacing: "-0.01em",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              textShadow: "0 8px 24px rgba(0,0,0,0.55)",
              maxWidth: width - padX * 2,
            }}
          >
            {beat.headline}
          </div>
        </div>

        {beat.subtitle ? (
          <div
            style={{
              marginTop: Math.round(22 * u),
              opacity: subReveal,
              transform: `translateY(${(1 - subReveal) * Math.round(18 * u)}px)`,
              display: "inline-flex",
              alignItems: "stretch",
              maxWidth: width - padX * 2,
              background: "rgba(6,6,11,0.66)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: Math.round(14 * u),
              padding: `${Math.round(16 * u)}px ${Math.round(20 * u)}px`,
              gap: Math.round(14 * u),
            }}
          >
            <div
              style={{
                width: Math.max(3, Math.round(4 * u)),
                borderRadius: 999,
                background: beat.accent,
                flexShrink: 0,
              }}
            />
            <div
              style={{
                color: "rgba(247,243,234,0.9)",
                fontSize: subSize,
                lineHeight: 1.36,
                fontWeight: 400,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {beat.subtitle}
            </div>
          </div>
        ) : null}
      </div>

      {/* Footer */}
      <div
        style={{
          position: "absolute",
          left: padX,
          right: padX,
          bottom: height * 0.045,
          transform: "translateY(50%)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          color: "rgba(255,255,255,0.6)",
          fontFamily: DISPLAY_FONT,
          fontSize: Math.round(17.5 * u),
          letterSpacing: "0.04em",
        }}
      >
        <span>YOUR VERSION / EDITABLE PROJECT</span>
        <span>
          {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
        </span>
      </div>
    </AbsoluteFill>
  );
};

export const Replica: React.FC = () => {
  const total = timeline.beats.length;
  return (
    <AbsoluteFill style={{ backgroundColor: "#06060b", fontFamily: CJK_FONT }}>
      {timeline.beats.map((beat, index) => (
        <Sequence key={beat.index} from={beat.startFrame} durationInFrames={beat.durationInFrames}>
          <BeatScene beat={beat} index={index} total={total} />
          {beat.voice ? <Audio src={staticFile(beat.voice)} /> : null}
        </Sequence>
      ))}
      {timeline.bgm ? <Audio src={staticFile(timeline.bgm.src)} volume={timeline.bgm.volume} loop /> : null}
    </AbsoluteFill>
  );
};
