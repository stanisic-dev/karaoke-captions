// Draw the caption on screen at time t onto a 2D canvas: each line centred as one group (measured with the real
// font), spoken words in one colour, the current word in the highlight colour, upcoming words dimmed.

import type { Caption } from "./layout.js";
import { karaokeAt, type WordStatus } from "./karaoke.js";

/** The part of CanvasRenderingContext2D the renderer uses (a real context fits). */
export interface CanvasLike {
  font: string;
  fillStyle: unknown;
  textAlign: string;
  textBaseline: string;
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  closePath(): void;
  fill(): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
}

export interface RenderColors {
  spoken?: string;
  current?: string;
  upcoming?: string;
}

export interface PillOptions {
  color?: string;
  /** padding in units of the font size. Default 0.45 horizontally, 0.25 vertically */
  padX?: number;
  padY?: number;
  /** corner radius in units of the font size. Default 0.5 */
  radius?: number;
}

export interface RenderOptions {
  width: number;
  height: number;
  /** px. Default 6.5 % of the height */
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string | number;
  /** line height in units of the font size. Default 1.25 */
  lineHeight?: number;
  colors?: RenderColors;
  /** Rounded box behind the block. true = defaults. */
  pill?: boolean | PillOptions;
  /** Keep text inside this fraction of the frame on every side. Default 0.05 */
  safeMargin?: number;
  position?: "bottom" | "center" | "top";
  /** Fill the current word from left to right with its progress instead of colouring it all at once. */
  sweep?: boolean;
}

export interface RenderedWord {
  text: string;
  x: number;
  y: number;
  width: number;
  status: WordStatus;
}

export interface RenderResult {
  font: string;
  fontSize: number;
  /** < 1 when the block was shrunk to fit inside the safe margins */
  scale: number;
  box: { x: number; y: number; w: number; h: number };
  words: RenderedWord[];
}

export const DEFAULT_COLORS: Required<RenderColors> = {
  spoken: "#ffffff",
  current: "#ffc857",
  upcoming: "rgba(255, 255, 255, 0.45)",
};

/** A `measure` for layoutCaptions that uses the canvas with the font you will draw with. */
export function canvasMeasure(ctx: CanvasLike, font: string): (text: string) => number {
  return (text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}

export function fontString(size: number, opts: Pick<RenderOptions, "fontFamily" | "fontWeight"> = {}): string {
  return `${opts.fontWeight ?? 700} ${Math.round(size * 100) / 100}px ${opts.fontFamily ?? "system-ui, sans-serif"}`;
}

function roundRect(ctx: CanvasLike, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function drawKaraoke(ctx: CanvasLike, captions: readonly Caption[], t: number, opts: RenderOptions): RenderResult | null {
  const state = karaokeAt(captions, t);
  if (!state) return null;
  const W = opts.width;
  const H = opts.height;
  const colors = { ...DEFAULT_COLORS, ...opts.colors };
  const margin = opts.safeMargin ?? 0.05;
  const lineHeight = opts.lineHeight ?? 1.25;
  const pill = opts.pill ? (opts.pill === true ? {} : opts.pill) : null;
  const padXu = pill ? pill.padX ?? 0.45 : 0;
  const padYu = pill ? pill.padY ?? 0.25 : 0;
  const lines = state.caption.lines;

  const measureAt = (size: number) => {
    ctx.font = fontString(size, opts);
    const space = ctx.measureText(" ").width;
    const widths = lines.map((l) => l.words.map((w) => ctx.measureText(w.text).width));
    const lineW = widths.map((ws) => ws.reduce((s, x) => s + x, 0) + space * Math.max(0, ws.length - 1));
    return { space, widths, lineW, maxW: Math.max(...lineW) };
  };

  let size = opts.fontSize ?? H * 0.065;
  let m = measureAt(size);
  const avail = W * (1 - 2 * margin);
  let scale = 1;
  const need = m.maxW + 2 * padXu * size;
  if (need > avail) {
    scale = avail / need;
    size *= scale;
    m = measureAt(size);
  }
  const font = fontString(size, opts);
  const lineH = size * lineHeight;
  const blockH = lineH * lines.length;
  const padX = padXu * size;
  const padY = padYu * size;
  const pos = opts.position ?? "bottom";
  const top =
    pos === "bottom" ? H * (1 - margin) - blockH - padY : pos === "top" ? H * margin + padY : (H - blockH) / 2;
  const box = { x: (W - m.maxW) / 2 - padX, y: top - padY, w: m.maxW + 2 * padX, h: blockH + 2 * padY };

  ctx.save();
  if (pill) {
    ctx.fillStyle = pill.color ?? "rgba(0, 0, 0, 0.55)";
    roundRect(ctx, box.x, box.y, box.w, box.h, (pill.radius ?? 0.5) * size);
    ctx.fill();
  }
  ctx.font = font;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const out: RenderedWord[] = [];
  let k = 0;
  lines.forEach((l, li) => {
    let x = (W - m.lineW[li]!) / 2;
    const y = top + li * lineH + lineH / 2;
    l.words.forEach((w, wi) => {
      const ws = state.words[k++]!;
      const width = m.widths[li]![wi]!;
      if (ws.status === "current" && opts.sweep) {
        ctx.fillStyle = colors.upcoming;
        ctx.fillText(w.text, x, y);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y - lineH / 2, width * ws.progress, lineH);
        ctx.clip();
        ctx.fillStyle = colors.current;
        ctx.fillText(w.text, x, y);
        ctx.restore();
      } else {
        ctx.fillStyle = colors[ws.status];
        ctx.fillText(w.text, x, y);
      }
      out.push({ text: w.text, x, y, width, status: ws.status });
      x += width + m.space;
    });
  });
  ctx.restore();
  return { font, fontSize: size, scale, box, words: out };
}
