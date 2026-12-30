import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeneratedAsset, RemixBeat } from "../../../shared/types.ts";
import { mediaUrl } from "../api.ts";

export interface PlayerApi {
  t: number;
  playing: boolean;
  duration: number;
  toggle: () => void;
  play: () => void;
  pause: () => void;
  seek: (sec: number) => void;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function beatAtTime(beats: RemixBeat[], t: number): RemixBeat | undefined {
  if (!beats.length) return undefined;
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (t >= b.startSec && (t < b.endSec || (i === beats.length - 1 && t <= b.endSec + 0.01))) return b;
  }
  return t < beats[0].startSec ? beats[0] : beats[beats.length - 1];
}

function safeSeek(audio: HTMLAudioElement, time: number): void {
  const apply = () => {
    try {
      audio.currentTime = Math.max(0, time);
    } catch {
      /* not ready yet */
    }
  };
  if (audio.readyState >= 1) apply();
  else audio.addEventListener("loadedmetadata", apply, { once: true });
}

/**
 * Lightweight timeline player: rAF clock + voice-over per beat + looping BGM.
 * Keeps everything in sync when scrubbing, skipping beats or pausing.
 */
export function usePlayer(projectId: string, beats: RemixBeat[], bgm?: GeneratedAsset): PlayerApi {
  const duration = beats.length ? beats[beats.length - 1].endSec : 0;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const beatsRef = useRef(beats);
  const durationRef = useRef(duration);
  const projectRef = useRef(projectId);
  const bgmRefData = useRef(bgm);
  const tRef = useRef(0);
  const playingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef(0);
  const voicesRef = useRef(new Map<string, HTMLAudioElement>());
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const currentBeatRef = useRef<string | null>(null);

  beatsRef.current = beats;
  durationRef.current = duration;
  projectRef.current = projectId;
  bgmRefData.current = bgm;

  const signature = useMemo(() => {
    const beatSig = beats
      .map((b) => `${b.id}:${b.startSec.toFixed(3)}:${b.endSec.toFixed(3)}:${b.voice?.path ?? ""}:${b.voice?.updatedAt ?? ""}`)
      .join("|");
    const bgmSig = bgm ? `${bgm.path}:${bgm.updatedAt}` : "";
    return `${projectId}::${beatSig}::${bgmSig}`;
  }, [projectId, beats, bgm]);

  const pauseVoices = useCallback(() => {
    for (const audio of voicesRef.current.values()) {
      audio.pause();
    }
    if (bgmAudioRef.current) bgmAudioRef.current.pause();
  }, []);

  const releaseAudio = useCallback(() => {
    for (const audio of voicesRef.current.values()) {
      audio.pause();
      audio.removeAttribute("src");
      try {
        audio.load();
      } catch {
        /* ignore */
      }
    }
    voicesRef.current.clear();
    if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
      bgmAudioRef.current.removeAttribute("src");
      bgmAudioRef.current = null;
    }
    currentBeatRef.current = null;
  }, []);

  const ensureVoice = useCallback((beat: RemixBeat): HTMLAudioElement | null => {
    if (!beat.voice?.path) return null;
    let audio = voicesRef.current.get(beat.id);
    if (!audio) {
      audio = new Audio(mediaUrl(projectRef.current, beat.voice.path, beat.voice.updatedAt));
      audio.preload = "auto";
      voicesRef.current.set(beat.id, audio);
    }
    return audio;
  }, []);

  const ensureBgm = useCallback((): HTMLAudioElement | null => {
    const data = bgmRefData.current;
    if (!data?.path) return null;
    if (!bgmAudioRef.current) {
      const audio = new Audio(mediaUrl(projectRef.current, data.path, data.updatedAt));
      audio.preload = "auto";
      audio.loop = true;
      audio.volume = 0.28;
      bgmAudioRef.current = audio;
    }
    return bgmAudioRef.current;
  }, []);

  const syncAudio = useCallback(
    (time: number, shouldPlay: boolean) => {
      const current = beatAtTime(beatsRef.current, time);
      for (const [id, audio] of voicesRef.current) {
        if (!current || id !== current.id) audio.pause();
      }
      if (!shouldPlay || !current) {
        pauseVoices();
        currentBeatRef.current = null;
        return;
      }
      currentBeatRef.current = current.id;
      if (current.voice?.path) {
        const audio = ensureVoice(current);
        if (audio) {
          const desired = Math.max(0, time - current.startSec);
          if (Math.abs(audio.currentTime - desired) > 0.22 || audio.paused) {
            safeSeek(audio, desired);
          }
          const p = audio.play();
          if (p && typeof p.catch === "function") p.catch(() => undefined);
        }
      }
      const bgmAudio = ensureBgm();
      if (bgmAudio) {
        const durationBgm = Number.isFinite(bgmAudio.duration) && bgmAudio.duration > 0 ? bgmAudio.duration : Infinity;
        const desiredBgm = durationBgm === Infinity ? 0 : time % durationBgm;
        if (Math.abs(bgmAudio.currentTime - desiredBgm) > 0.35 || bgmAudio.paused) safeSeek(bgmAudio, desiredBgm);
        const p = bgmAudio.play();
        if (p && typeof p.catch === "function") p.catch(() => undefined);
      }
    },
    [ensureBgm, ensureVoice, pauseVoices],
  );

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startLoop = useCallback(() => {
    stopLoop();
    lastTsRef.current = performance.now();
    const tick = (ts: number) => {
      if (!playingRef.current) return;
      const dt = Math.min(0.25, Math.max(0, (ts - lastTsRef.current) / 1000));
      lastTsRef.current = ts;
      const dur = durationRef.current;
      let next = tRef.current + dt;
      if (next >= dur) {
        tRef.current = dur;
        setT(dur);
        playingRef.current = false;
        setPlaying(false);
        pauseVoices();
        stopLoop();
        return;
      }
      const prev = beatAtTime(beatsRef.current, tRef.current);
      const cur = beatAtTime(beatsRef.current, next);
      tRef.current = next;
      setT(next);
      if (prev?.id !== cur?.id) syncAudio(next, true);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [pauseVoices, stopLoop, syncAudio]);

  const play = useCallback(() => {
    if (!beatsRef.current.length) return;
    let start = tRef.current;
    if (start >= durationRef.current - 0.06) start = 0;
    tRef.current = start;
    setT(start);
    playingRef.current = true;
    setPlaying(true);
    syncAudio(start, true);
    startLoop();
  }, [startLoop, syncAudio]);

  const pause = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    stopLoop();
    pauseVoices();
  }, [pauseVoices, stopLoop]);

  const toggle = useCallback(() => {
    if (playingRef.current) pause();
    else play();
  }, [pause, play]);

  const seek = useCallback(
    (sec: number) => {
      const clamped = clamp(sec, 0, durationRef.current);
      tRef.current = clamped;
      setT(clamped);
      syncAudio(clamped, playingRef.current);
      if (playingRef.current) {
        lastTsRef.current = performance.now();
        if (rafRef.current === null) startLoop();
      }
    },
    [startLoop, syncAudio],
  );

  // Reset whenever the audio layout changes (new voice files, durations, BGM).
  useEffect(() => {
    playingRef.current = false;
    setPlaying(false);
    stopLoop();
    releaseAudio();
    tRef.current = 0;
    setT(0);
    return () => {
      playingRef.current = false;
      stopLoop();
      releaseAudio();
    };
  }, [signature, releaseAudio, stopLoop]);

  // A new project id always resets the transport.
  useEffect(() => {
    playingRef.current = false;
    setPlaying(false);
    stopLoop();
    releaseAudio();
    tRef.current = 0;
    setT(0);
  }, [projectId, releaseAudio, stopLoop]);

  return { t, playing, duration, toggle, play, pause, seek };
}
