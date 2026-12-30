import { even } from "./ffmpeg.ts";
import type { Project } from "../shared/types.ts";

/** High-resolution canvas used for generated backgrounds / demo cards. */
export function cardDimensions(project: Project): { width: number; height: number } {
  switch (project.source.aspect) {
    case "9:16":
      return { width: 1080, height: 1920 };
    case "16:9":
      return { width: 1920, height: 1080 };
    case "1:1":
      return { width: 1080, height: 1080 };
    case "4:5":
      return { width: 1080, height: 1350 };
    default: {
      const w = project.source.width || 1080;
      const h = project.source.height || 1920;
      const scale = 1600 / Math.max(w, h);
      return { width: even(w * scale), height: even(h * scale) };
    }
  }
}

/** Video dimensions used for previews, NLE clips and Remotion. */
export function outputDimensions(project: Project): { width: number; height: number } {
  switch (project.source.aspect) {
    case "9:16":
      return { width: 720, height: 1280 };
    case "16:9":
      return { width: 1280, height: 720 };
    case "1:1":
      return { width: 720, height: 720 };
    case "4:5":
      return { width: 720, height: 900 };
    default: {
      const w = project.source.width || 1080;
      const h = project.source.height || 1920;
      const scale = 1280 / Math.max(w, h);
      return { width: even(w * scale), height: even(h * scale) };
    }
  }
}
