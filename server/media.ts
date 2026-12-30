import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import { ROLE_META, pad2 } from "../shared/meta.ts";
import type { BeatRole } from "../shared/types.ts";

/* ------------------------------------------------------------------ */
/* Fonts                                                               */
/* ------------------------------------------------------------------ */

const FONT_CANDIDATES = {
  bold: [
    process.env.VF_FONT_BOLD,
    "C:/Windows/Fonts/msyhbd.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
  ],
  regular: [
    process.env.VF_FONT_REGULAR,
    "C:/Windows/Fonts/msyh.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
  ],
  display: [
    process.env.VF_FONT_DISPLAY,
    "C:/Windows/Fonts/bahnschrift.ttf",
    "C:/Windows/Fonts/impact.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
  ],
};

let fontsReady = false;
let hasCjk = false;
let hasCjkBold = false;
let hasDisplay = false;

function registerFirst(candidates: Array<string | undefined>, alias: string): boolean {
  for (const p of candidates) {
    if (!p) continue;
    try {
      if (fsSync.existsSync(p) && GlobalFonts.registerFromPath(p, alias)) return true;
    } catch {
      /* try next */
    }
  }
  return false;
}

export function ensureFonts(): void {
  if (fontsReady) return;
  fontsReady = true;
  hasCjkBold = registerFirst(FONT_CANDIDATES.bold, "VF Sans Bold");
  hasCjk = registerFirst(FONT_CANDIDATES.regular, "VF Sans");
  hasDisplay = registerFirst(FONT_CANDIDATES.display, "VF Display");
  if (!hasCjkBold && hasCjk) {
    hasCjkBold = registerFirst(FONT_CANDIDATES.regular, "VF Sans Bold");
  }
}

export function fontsStatus(): { cjk: boolean; cjkBold: boolean; display: boolean } {
  ensureFonts();
  return { cjk: hasCjk, cjkBold: hasCjkBold, display: hasDisplay };
}

function cjkFont(size: number, bold = true): string {
  const families: string[] = [];
  if (bold && hasCjkBold) families.push('"VF Sans Bold"');
  if (hasCjk) families.push('"VF Sans"');
  families.push('"Microsoft YaHei"', '"PingFang SC"', '"Noto Sans CJK SC"', '"WenQuanYi Zen Hei"', "sans-serif");
  return `${bold ? 700 : 400} ${Math.round(size)}px ${families.join(", ")}`;
}

function displayFont(size: number): string {
  const families: string[] = [];
  if (hasDisplay) families.push('"VF Display"');
  families.push('"Bahnschrift"', '"DIN Alternate"', '"Arial Black"', '"Impact"', '"DejaVu Sans"', "sans-serif");
  return `${Math.round(size)}px ${families.join(", ")}`;
}

/* ------------------------------------------------------------------ */
/* Color helpers                                                       */
/* ------------------------------------------------------------------ */

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 92, 53];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function luma(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function saturation(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

export function isAccentColor(hex: string): boolean {
  const l = luma(hex);
  return l > 0.13 && l < 0.9 && saturation(hex) > 0.28;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* Text wrapping                                                       */
/* ------------------------------------------------------------------ */

export function wrapLines(ctx: any, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = String(text ?? "").replace(/\r/g, "").split("\n");
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    const tokens = para.match(/[A-Za-z0-9][A-Za-z0-9'’\-_.]*|\s+|[^\sA-Za-z0-9]/gu) ?? [para];
    let line = "";
    for (const token of tokens) {
      const candidate = line + token;
      if (ctx.measureText(candidate).width <= maxWidth || !line.trim()) {
        line = candidate;
      } else {
        lines.push(line.trimEnd());
        line = token.trimStart();
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
  }
  while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines.length ? lines : [""];
}

/** True when a wrapped paragraph leaves only 1-2 characters on its last line. */
function hasWidowLine(ctx: any, text: string, maxWidth: number): boolean {
  for (const para of String(text ?? "").replace(/\r/g, "").split("\n")) {
    if (!para.trim()) continue;
    const wrapped = wrapLines(ctx, para, maxWidth);
    if (wrapped.length > 1) {
      const tail = Array.from(wrapped[wrapped.length - 1].trim()).length;
      if (tail > 0 && tail <= 2) return true;
    }
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Demo background cards                                               */
/* ------------------------------------------------------------------ */

export interface DemoCardOptions {
  outPath: string;
  width: number;
  height: number;
  index: number;
  total: number;
  role: BeatRole;
  palette: string[];
  variant?: number;
}

/**
 * Draw an original, abstract motion-graphic style background. It never
 * includes the headline (typography is layered on top by the studio, the
 * preview renderer and Remotion), which keeps text fully editable.
 */
export async function generateDemoCard(opts: DemoCardOptions): Promise<void> {
  ensureFonts();
  const { width: w, height: h, index, total, role, palette, outPath } = opts;
  const variant = opts.variant ?? 0;
  const roleColor = ROLE_META[role].color;
  const cleanPalette = (palette ?? []).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c));
  const vivid = cleanPalette.filter(isAccentColor);
  const accent = roleColor === "#f4f1ea" ? "#f4f1ea" : roleColor;
  const second = vivid.find((c) => c.toLowerCase() !== accent.toLowerCase()) ?? (vivid[0] ?? "#8b7cff");
  const third = vivid.find((c) => c !== second) ?? "#d8ff4f";
  const seedBase = cleanPalette.reduce((acc, c) => acc + parseInt(c.slice(1), 16), 0);
  const rnd = mulberry32((seedBase + (index + 1) * 977 + variant * 131) >>> 0);
  const dark = "#06060b";
  const base = mix(dark, cleanPalette[0] ?? "#12121a", 0.3);
  const u = Math.min(w, h) / 1080;

  const canvas = createCanvas(w, h);
  const ctx: any = canvas.getContext("2d");

  // Base gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, mix(base, dark, 0.22));
  bg.addColorStop(0.55, mix(base, accent, 0.17));
  bg.addColorStop(1, "#050509");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Big soft colour fields (radial gradients, no canvas filter dependency)
  const glow = (cx: number, cy: number, r: number, color: string, alpha: number) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.55, rgba(color, alpha * 0.34));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  glow(w * (0.82 + (rnd() - 0.5) * 0.12), h * (0.2 + (rnd() - 0.5) * 0.08), w * 0.85, accent, role === "cta" ? 0.35 : 0.55);
  glow(w * (0.08 + rnd() * 0.15), h * (0.74 + (rnd() - 0.5) * 0.1), w * 0.72, second, 0.4);
  glow(w * (0.55 + rnd() * 0.2), h * (0.95 + (rnd() - 0.5) * 0.06), w * 0.65, third, 0.16);

  // Subtle grid
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth = Math.max(1, w * 0.0012);
  const step = w / 12;
  for (let x = step; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = step; y < h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();

  // Diagonal ribbon
  ctx.save();
  ctx.translate(w * (0.62 + (rnd() - 0.5) * 0.1), h * (0.5 + (rnd() - 0.5) * 0.12));
  ctx.rotate(-0.42 + (rnd() - 0.5) * 0.35);
  const ribbon = ctx.createLinearGradient(-w * 0.55, 0, w * 0.55, 0);
  ribbon.addColorStop(0, rgba(accent, 0.0));
  ribbon.addColorStop(0.25, rgba(accent, 0.8));
  ribbon.addColorStop(0.7, rgba(second, 0.62));
  ribbon.addColorStop(1, rgba(second, 0));
  ctx.fillStyle = ribbon;
  roundRect(ctx, -w * 0.62, -h * 0.048, w * 1.24, h * 0.096, w * 0.02);
  ctx.fill();
  ctx.restore();

  // Thin accent line
  ctx.save();
  ctx.strokeStyle = rgba("#ffffff", 0.32);
  ctx.lineWidth = Math.max(1.5, w * 0.002);
  ctx.beginPath();
  const lineY = h * 0.115;
  ctx.moveTo(w * 0.065, lineY);
  ctx.lineTo(w * 0.935, lineY);
  ctx.stroke();
  ctx.restore();

  // Floating shapes
  for (let i = 0; i < 3; i++) {
    const cx = w * (0.15 + rnd() * 0.72);
    const cy = h * (0.16 + rnd() * 0.6);
    const radius = w * (0.1 + rnd() * 0.16);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = i % 2 ? rgba(second, 0.22) : rgba("#ffffff", 0.055);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba("#ffffff", 0.16);
    ctx.lineWidth = Math.max(1.2, w * 0.0016);
    ctx.stroke();
    ctx.restore();
  }

  // Large outlined ring
  ctx.save();
  ctx.strokeStyle = rgba("#ffffff", 0.2);
  ctx.lineWidth = w * 0.006;
  ctx.beginPath();
  ctx.arc(w * (0.86 + (rnd() - 0.5) * 0.1), h * (0.36 + (rnd() - 0.5) * 0.08), w * 0.3, 0, Math.PI * 1.72);
  ctx.stroke();
  ctx.restore();

  // Giant outlined scene number
  ctx.save();
  const numSize = w * 0.46;
  ctx.font = displayFont(numSize);
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.lineWidth = Math.max(2, w * 0.0032);
  ctx.strokeStyle = rgba("#ffffff", 0.17);
  ctx.strokeText(pad2(index + 1), w * 0.965, h * 0.975);
  ctx.restore();

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, canvas.toBuffer("image/png"));
}

/* ------------------------------------------------------------------ */
/* Preview frames (typography baked)                                   */
/* ------------------------------------------------------------------ */

export interface PreviewFrameOptions {
  backgroundPath: string;
  outPath: string;
  width: number;
  height: number;
  index: number;
  total: number;
  role: BeatRole;
  headline: string;
  subtitle: string;
  accent?: string;
}

/**
 * Render a fully composed frame (background + role chip + headline +
 * subtitle). Used for the flattened preview MP4 and the demo reference video.
 * Keep the layout in sync with templates/remotion/src/Replica.tsx.
 */
export async function renderPreviewFrame(opts: PreviewFrameOptions): Promise<void> {
  ensureFonts();
  const { width: w, height: h, index, total, role, headline, subtitle } = opts;
  const accent = /^#[0-9a-fA-F]{6}$/.test(opts.accent ?? "") ? (opts.accent as string) : ROLE_META[role].color;
  const canvas = createCanvas(w, h);
  const ctx: any = canvas.getContext("2d");
  const u = Math.min(w, h) / 1080;
  const cream = "#f7f3ea";

  // Background: cover crop
  const img = await loadImage(opts.backgroundPath);
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.fillStyle = "#06060b";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);

  // Legibility gradients
  const topGrad = ctx.createLinearGradient(0, 0, 0, h * 0.28);
  topGrad.addColorStop(0, "rgba(4,4,8,0.68)");
  topGrad.addColorStop(1, "rgba(4,4,8,0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, w, h * 0.28);
  const bottomGrad = ctx.createLinearGradient(0, h * 0.36, 0, h);
  bottomGrad.addColorStop(0, "rgba(4,4,8,0)");
  bottomGrad.addColorStop(0.45, "rgba(4,4,8,0.34)");
  bottomGrad.addColorStop(1, "rgba(4,4,8,0.92)");
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, h * 0.36, w, h * 0.64);

  const padX = w * 0.072;
  const maxW = w - padX * 2;

  // Role chip (top left)
  const chipText = `${pad2(index + 1)} / ${pad2(total)}  ·  ${ROLE_META[role].label}`;
  const chipFont = w * 0.0245;
  ctx.font = cjkFont(chipFont, true);
  const chipTextW = ctx.measureText(chipText).width;
  const chipH = chipFont * 2.1;
  const chipPadX = chipFont * 0.8;
  const dotR = chipFont * 0.22;
  const chipW = chipTextW + chipPadX * 2 + dotR * 2 + chipFont * 0.55;
  const chipX = padX;
  const chipY = h * 0.05;
  roundRect(ctx, chipX, chipY, chipW, chipH, chipH / 2);
  ctx.fillStyle = "rgba(6,6,11,0.62)";
  ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.85);
  ctx.lineWidth = Math.max(1.5, 1.6 * u);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(chipX + chipPadX + dotR, chipY + chipH / 2, dotR, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = cream;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(chipText, chipX + chipPadX + dotR * 2 + chipFont * 0.55, chipY + chipH / 2 + chipFont * 0.05);

  // Top-right wordmark
  ctx.textAlign = "right";
  ctx.font = displayFont(w * 0.0185);
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fillText("VIRALFORGE", w - padX, chipY + chipH / 2 + w * 0.003);

  // Footer
  const footerY = h - h * 0.045;
  ctx.textAlign = "left";
  ctx.font = displayFont(w * 0.0175);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.fillText("YOUR VERSION  /  EDITABLE PROJECT", padX, footerY);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fillText(`${pad2(index + 1)} / ${pad2(total)}`, w - padX, footerY);

  // Layout bottom-up
  const contentBottom = h - h * 0.095;
  let cursorY = contentBottom;
  const portrait = h >= w;
  const maxHeadlineLines = portrait ? 4 : 2;

  // Subtitle box
  if (subtitle && subtitle.trim()) {
    const subSize = Math.max(18, (portrait ? 31 : 27) * u);
    ctx.font = cjkFont(subSize, false);
    const boxPadX = subSize * 0.66;
    const boxPadY = subSize * 0.52;
    const barW = Math.max(3, 4 * u);
    const innerMaxW = maxW - boxPadX * 2 - barW - subSize * 0.45;
    const subLines = wrapLines(ctx, subtitle.trim(), innerMaxW).slice(0, 3);
    const lineH = subSize * 1.36;
    const longest = Math.max(...subLines.map((l) => ctx.measureText(l).width), 0);
    const boxW = Math.min(maxW, longest + boxPadX * 2 + barW + subSize * 0.45);
    const boxH = subLines.length * lineH + boxPadY * 2 - subSize * 0.2;
    const boxY = cursorY - boxH;
    roundRect(ctx, padX, boxY, boxW, boxH, Math.max(8, 14 * u));
    ctx.fillStyle = "rgba(6,6,11,0.66)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = Math.max(1, 1.1 * u);
    ctx.stroke();
    roundRect(ctx, padX + boxPadX * 0.42, boxY + boxPadY * 0.7, barW, boxH - boxPadY * 1.4, barW / 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.fillStyle = "rgba(247,243,234,0.9)";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = cjkFont(subSize, false);
    subLines.forEach((line, i) => {
      ctx.fillText(line, padX + boxPadX + barW + subSize * 0.25, boxY + boxPadY + i * lineH);
    });
    cursorY = boxY - 22 * u;
  }

  // Headline: auto-fit
  const maxHeadlineH = h * (portrait ? 0.37 : 0.34);
  let size = 102 * u;
  const minSize = 54 * u;
  let lines: string[] = [];
  while (size >= minSize) {
    ctx.font = cjkFont(size, true);
    const headlineText = (headline || "").trim() || " ";
    const candidate = wrapLines(ctx, headlineText, maxW);
    const lineH = size * 1.15;
    if (
      candidate.length <= maxHeadlineLines &&
      candidate.length * lineH <= maxHeadlineH &&
      !hasWidowLine(ctx, headlineText, maxW)
    ) {
      lines = candidate;
      break;
    }
    size *= 0.94;
  }
  if (!lines.length) {
    size = minSize;
    ctx.font = cjkFont(size, true);
    lines = wrapLines(ctx, (headline || "").trim() || " ", maxW).slice(0, maxHeadlineLines);
  }
  const lineH = size * 1.15;
  const totalH = lines.length * lineH;
  const barH = Math.max(4, 7 * u);
  const barW = Math.max(48, 76 * u);
  const barY = cursorY - totalH - barH - 20 * u;
  // Accent bar above the headline
  roundRect(ctx, padX, barY, barW, barH, barH / 2);
  ctx.fillStyle = accent;
  ctx.fill();
  const startY = barY + barH + 20 * u;
  ctx.font = cjkFont(size, true);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 24 * u;
  ctx.shadowOffsetY = 8 * u;
  ctx.fillStyle = cream;
  lines.forEach((line, i) => {
    ctx.fillText(line, padX, startY + i * lineH + (lineH - size) * 0.12);
  });
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  await fs.writeFile(opts.outPath, canvas.toBuffer("image/png"));
}

/* ------------------------------------------------------------------ */
/* Image analysis helpers                                              */
/* ------------------------------------------------------------------ */

export interface ImageStats {
  palette: string[];
  brightness: number;
  saturation: number;
}

export async function analyzeImageStats(filePath: string): Promise<ImageStats> {
  const img = await loadImage(filePath);
  const size = 56;
  const canvas = createCanvas(size, size);
  const ctx: any = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, size, size);
  const data: Uint8ClampedArray = ctx.getImageData(0, 0, size, size).data;
  const buckets = new Map<number, { count: number; r: number; g: number; b: number; sat: number }>();
  let sumLuma = 0;
  let sumSat = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const sat = max === 0 ? 0 : (max - min) / max;
    sumLuma += l;
    sumSat += sat;
    n++;
    // Accent palette: ignore near-black, near-white and grey pixels.
    if (l < 0.12 || l > 0.92 || sat < 0.22) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0, sat: 0 };
    bucket.count++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.sat += sat;
    buckets.set(key, bucket);
  }
  const sorted = [...buckets.values()].sort((a, b) => b.count * (0.4 + b.sat / b.count) - a.count * (0.4 + a.sat / a.count));
  const palette: string[] = [];
  for (const b of sorted) {
    const hex = rgbToHex(b.r / b.count, b.g / b.count, b.b / b.count);
    if (palette.some((p) => colorDistance(p, hex) < 46)) continue;
    palette.push(hex);
    if (palette.length >= 4) break;
  }
  if (palette.length < 2) {
    // Fallback: most common coarse colour, then a complementary default.
    const freq = new Map<number, { count: number; r: number; g: number; b: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const f = freq.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
      f.count++;
      f.r += r;
      f.g += g;
      f.b += b;
      freq.set(key, f);
    }
    const top = [...freq.values()].sort((a, b) => b.count - a.count).slice(0, 3);
    for (const t of top) {
      const hex = rgbToHex(t.r / t.count, t.g / t.count, t.b / t.count);
      if (!palette.some((p) => colorDistance(p, hex) < 40)) palette.push(hex);
    }
  }
  for (const fallback of ["#ff5c35", "#8b7cff", "#d8ff4f", "#4dd6c1"]) {
    if (palette.length >= 4) break;
    if (!palette.includes(fallback)) palette.push(fallback);
  }
  return {
    palette: palette.slice(0, 4),
    brightness: n ? sumLuma / n : 0.5,
    saturation: n ? sumSat / n : 0.3,
  };
}

function colorDistance(a: string, b: string): number {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return Math.sqrt((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2);
}

export async function resizeForLLM(filePath: string, maxDim = 512): Promise<string> {
  const img = await loadImage(filePath);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = createCanvas(w, h);
  const ctx: any = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const buffer = canvas.toBuffer("image/jpeg", 82);
  return `data:image/jpeg;base64,${buffer.toString("base64")}`;
}

export async function validateImageBuffer(buffer: Buffer): Promise<{ width: number; height: number }> {
  const img = await loadImage(buffer);
  if (!img.width || !img.height) throw new Error("图片无效");
  return { width: img.width, height: img.height };
}

export async function validateImageFile(filePath: string): Promise<{ width: number; height: number }> {
  const buffer = await fs.readFile(filePath);
  return validateImageBuffer(buffer);
}
