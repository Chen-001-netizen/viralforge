import path from "node:path";
import type { Project } from "../../shared/types.ts";
import { ROLE_META, pad2 } from "../../shared/meta.ts";

/**
 * Export an OpenTimelineIO timeline (OTIO_SCHEMA 1.x concepts, JSON).
 *
 * Video track: one contiguous clip per beat, referencing silent H.264 clips
 * in `assets/beat_XX.mp4`. Typography is NOT baked into those clips; it lives
 * in the exported SRT / docs / Remotion project so it stays editable.
 *
 * Audio tracks: voice-over clips positioned with Gap items, plus a BGM track.
 */
export function buildOtio(project: Project, opts: { fps?: number; width: number; height: number }): unknown {
  const fps = opts.fps ?? 30;
  const beats = project.remix.beats;
  const totalSec = beats.length ? beats[beats.length - 1].endSec : 0;
  const totalFrames = Math.max(1, Math.round(totalSec * fps));

  const rt = (value: number, rate = fps) => ({ OTIO_SCHEMA: "RationalTime.1", rate, value });
  const tr = (start: number, duration: number) => ({
    OTIO_SCHEMA: "TimeRange.1",
    start_time: rt(start),
    duration: rt(duration),
  });
  const meta = (data: Record<string, unknown>) => ({ viralforge: data });

  const external = (name: string, target: string, frames: number) => ({
    OTIO_SCHEMA: "ExternalReference.1",
    metadata: {},
    name,
    available_range: tr(0, frames),
    available_image_bounds: null,
    target_url: target,
  });

  const clip = (name: string, target: string, frames: number, data: Record<string, unknown>) => ({
    OTIO_SCHEMA: "Clip.1",
    metadata: meta(data),
    name,
    source_range: tr(0, frames),
    effects: [],
    markers: [],
    enabled: true,
    media_reference: external(name, target, frames),
  });

  const gap = (frames: number) => ({
    OTIO_SCHEMA: "Gap.1",
    metadata: {},
    name: "silence",
    source_range: tr(0, frames),
    effects: [],
    markers: [],
    enabled: true,
  });

  const track = (name: string, kind: "Video" | "Audio", children: unknown[]) => ({
    OTIO_SCHEMA: "Track.1",
    metadata: {},
    name,
    kind,
    source_range: null,
    effects: [],
    markers: [],
    enabled: true,
    children,
  });

  const videoClips = beats.map((beat, i) => {
    const startFrame = Math.round(beat.startSec * fps);
    const endFrame = i === beats.length - 1 ? totalFrames : Math.round(beat.endSec * fps);
    const frames = Math.max(1, endFrame - startFrame);
    return clip(
      `${pad2(i + 1)} · ${ROLE_META[beat.role].label} — ${beat.headline.replace(/\n/g, " ").slice(0, 30)}`,
      `assets/beat_${pad2(i + 1)}.mp4`,
      frames,
      {
        index: i + 1,
        role: beat.role,
        roleLabel: ROLE_META[beat.role].label,
        startSec: beat.startSec,
        endSec: beat.endSec,
        headline: beat.headline,
        subtitle: beat.subtitle,
        narration: beat.narration,
        motion: beat.motion,
        note: "Silent background clip. Add titles from captions.srt or open the Remotion project.",
      },
    );
  });

  const voiceChildren: unknown[] = [];
  let cursor = 0;
  beats.forEach((beat, i) => {
    if (!beat.voice?.path) return;
    const startFrame = Math.round(beat.startSec * fps);
    const beatFrames = Math.max(1, Math.round(beat.endSec * fps) - startFrame);
    const voiceFrames = Math.max(1, Math.min(beatFrames, Math.ceil((beat.voice.durationSec ?? 0) * fps)));
    if (startFrame > cursor) {
      voiceChildren.push(gap(startFrame - cursor));
      cursor = startFrame;
    }
    const ext = path.extname(beat.voice.path).replace(".", "") || "wav";
    voiceChildren.push(
      clip(`VO ${pad2(i + 1)} · ${beat.narration.slice(0, 24)}`, `assets/beat_${pad2(i + 1)}_voice.${ext}`, voiceFrames, {
        index: i + 1,
        kind: "voice",
        narration: beat.narration,
        provider: beat.voice.provider,
      }),
    );
    cursor += voiceFrames;
  });
  if (cursor < totalFrames) voiceChildren.push(gap(totalFrames - cursor));
  if (!voiceChildren.length) voiceChildren.push(gap(totalFrames));

  const audioChildren: unknown[] = [];
  if (project.remix.bgm?.path) {
    const ext = path.extname(project.remix.bgm.path).replace(".", "") || "mp3";
    audioChildren.push(
      clip(`BGM · ${project.remix.bgm.moodLabel ?? "本地合成节拍"}`, `assets/bgm.${ext}`, totalFrames, {
        kind: "bgm",
        provider: project.remix.bgm.provider,
        note: project.remix.bgm.note ?? "",
        bpm: project.remix.bgm.bpm ?? null,
      }),
    );
  }

  const tracks: unknown[] = [track("V1 · 画面（无字）", "Video", videoClips), track("A1 · 口播", "Audio", voiceChildren)];
  if (audioChildren.length) tracks.push(track("A2 · BGM", "Audio", audioChildren));

  return {
    OTIO_SCHEMA: "Timeline.1",
    metadata: meta({
      schema: project.schema,
      projectId: project.id,
      title: project.remix.title ?? project.title,
      generatedAt: new Date().toISOString(),
      durationSec: totalSec,
      video: { width: opts.width, height: opts.height, fps },
      disclosure: "AI-assisted remix. Verify rights and label AI-generated content where required.",
    }),
    name: project.remix.title ?? project.title,
    global_start_time: rt(0),
    tracks: {
      OTIO_SCHEMA: "Stack.1",
      metadata: {},
      name: "tracks",
      source_range: null,
      effects: [],
      markers: [],
      children: tracks,
    },
  };
}
