import path from "node:path";
import { pad2 } from "../../shared/meta.ts";
import type { RemixBeat, Project } from "../../shared/types.ts";

export function beatBgName(beat: RemixBeat | undefined, index: number): string {
  const ext = path.extname(beat?.asset?.path ?? ".png") || ".png";
  return `beat_${pad2(index + 1)}_bg${ext}`;
}

export function beatVoiceName(beat: RemixBeat | undefined, index: number): string | undefined {
  if (!beat?.voice?.path) return undefined;
  const ext = path.extname(beat.voice.path) || ".wav";
  return `beat_${pad2(index + 1)}_voice${ext}`;
}

export function bgmName(project: Project): string | undefined {
  if (!project.remix.bgm?.path) return undefined;
  const ext = path.extname(project.remix.bgm.path) || ".mp3";
  return `bgm${ext}`;
}

export function beatClipName(index: number): string {
  return `beat_${pad2(index + 1)}.mp4`;
}
