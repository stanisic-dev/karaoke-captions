// Subtitle files from caption blocks: SRT (plain), WebVTT (with inline word timestamps) and ASS (with \k karaoke).

import type { Caption } from "./layout.js";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function clock(ms: number, sep: string, fracDigits: 3 | 2): string {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor(total / 60_000) % 60;
  const s = Math.floor(total / 1000) % 60;
  const frac = fracDigits === 3 ? pad(total % 1000, 3) : pad(Math.floor((total % 1000) / 10), 2);
  return `${fracDigits === 3 ? pad(h) : h}:${pad(m)}:${pad(s)}${sep}${frac}`;
}

/** 3725.5 → "01:02:05,500" */
export const srtTime = (sec: number) => clock(sec * 1000, ",", 3);
/** 3725.5 → "01:02:05.500" */
export const vttTime = (sec: number) => clock(sec * 1000, ".", 3);
/** 3725.5 → "1:02:05.50" (ASS uses centiseconds and a one-digit hour) */
export const assTime = (sec: number) => clock(Math.round(sec * 100) * 10, ".", 2);

/** Start and end in whole milliseconds, end at least 1 ms after start. */
function cueMs(c: Caption): [number, number] {
  const a = Math.round(c.start * 1000);
  return [a, Math.max(a + 1, Math.round(c.end * 1000))];
}

export function toSRT(captions: readonly Caption[]): string {
  return captions
    .map((c, i) => {
      const [a, b] = cueMs(c);
      return `${i + 1}\n${clock(a, ",", 3)} --> ${clock(b, ",", 3)}\n${c.lines.map((l) => l.text).join("\n")}\n`;
    })
    .join("\n");
}

export interface VttOptions {
  /** Add `<00:00:01.200><c>word</c>` timing to every word. Default true. */
  karaoke?: boolean;
}

const vttEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function toVTT(captions: readonly Caption[], opts: VttOptions = {}): string {
  const karaoke = opts.karaoke ?? true;
  const cues = captions.map((c) => {
    const [a, b] = cueMs(c);
    const text = c.lines
      .map((l) =>
        l.words
          .map((w) => {
            const esc = vttEscape(w.text);
            if (!karaoke) return esc;
            const ms = Math.round(w.start * 1000);
            // WebVTT only allows a timestamp strictly inside the cue
            const ts = ms > a && ms < b ? `<${clock(ms, ".", 3)}>` : "";
            return `${ts}<c>${esc}</c>`;
          })
          .join(" "),
      )
      .join("\n");
    return `${clock(a, ".", 3)} --> ${clock(b, ".", 3)}\n${text}\n`;
  });
  return `WEBVTT\n\n${cues.join("\n")}`;
}

export interface AssColors {
  /** after the word was spoken. Default "#ffffff" */
  spoken?: string;
  /** while the word is spoken. Default "#ffc857" */
  current?: string;
  /** before the word. Default "#ffffff73" (white, ~45 % opacity) */
  upcoming?: string;
  /** text outline. Default "#000000" */
  outline?: string;
  /** box behind the text when `box` is on. Default "#00000099" */
  back?: string;
}

export interface AssOptions {
  width?: number;
  height?: number;
  fontName?: string;
  fontSize?: number;
  bold?: boolean;
  colors?: AssColors;
  /** Opaque box behind the text (BorderStyle 3) instead of an outline. Default false. */
  box?: boolean;
  outline?: number;
  marginV?: number;
  marginH?: number;
  /** "three": \k plus a colour change at the end of every word, so the current word has its own colour (default).
   *  "k": plain \k (two colours). "kf": \kf, a left-to-right fill. */
  mode?: "three" | "k" | "kf";
  title?: string;
  styleName?: string;
}

/** "#rrggbb" / "#rgb" / "#rrggbbaa" → [r, g, b, a] with a in 0–255 (255 = opaque). */
export function parseHex(hex: string): [number, number, number, number] {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) throw new RangeError(`not a hex colour: ${hex}`);
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) : 255];
}

const hx = (n: number) => n.toString(16).toUpperCase().padStart(2, "0");
/** Style colour: &HAABBGGRR, where AA is transparency (00 = opaque). */
export function assColor(hex: string): string {
  const [r, g, b, a] = parseHex(hex);
  return `&H${hx(255 - a)}${hx(b)}${hx(g)}${hx(r)}`;
}
/** Inline colour for \1c: &HBBGGRR& */
export function assInlineColor(hex: string): string {
  const [r, g, b] = parseHex(hex);
  return `&H${hx(b)}${hx(g)}${hx(r)}&`;
}

/** Braces start override blocks and a backslash starts \N, \h…; keep them out of the text. */
const assEscape = (s: string) => s.replace(/\\/g, "⧵").replace(/\{/g, "(").replace(/\}/g, ")");

export function assHeader(opts: AssOptions = {}): string {
  const c = opts.colors ?? {};
  const w = opts.width ?? 1920;
  const h = opts.height ?? 1080;
  const style = [
    opts.styleName ?? "Karaoke",
    opts.fontName ?? "Arial",
    opts.fontSize ?? Math.round(h * 0.065),
    assColor(c.spoken ?? "#ffffff"),
    assColor(c.upcoming ?? "#ffffff73"),
    assColor(c.outline ?? "#000000"),
    assColor(c.back ?? "#00000099"),
    opts.bold === false ? 0 : -1,
    0, 0, 0, 100, 100, 0, 0,
    opts.box ? 3 : 1,
    opts.outline ?? (opts.box ? 12 : 3),
    0,
    2,
    opts.marginH ?? Math.round(w * 0.05),
    opts.marginH ?? Math.round(w * 0.05),
    opts.marginV ?? Math.round(h * 0.07),
    1,
  ].join(",");
  return [
    "[Script Info]",
    "; Script generated by karaoke-captions",
    `Title: ${opts.title ?? "Karaoke captions"}`,
    "ScriptType: v4.00+",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    `PlayResX: ${w}`,
    `PlayResY: ${h}`,
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ${style}`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ].join("\n");
}

/**
 * The karaoke text of one event. Times are counted in centiseconds from the event start and rounded once per
 * boundary, so rounding never drifts across a long line. Silence between words becomes an empty-text syllable.
 */
export function assKaraokeText(c: Caption, opts: AssOptions = {}): string {
  const mode = opts.mode ?? "three";
  const tag = mode === "kf" ? "\\kf" : "\\k";
  const colors = opts.colors ?? {};
  const cur = assInlineColor(colors.current ?? "#ffc857");
  const spoken = assInlineColor(colors.spoken ?? "#ffffff");
  const startCs = Math.round(c.start * 100);
  const cs = (sec: number) => Math.max(0, Math.round(sec * 100) - startCs);
  let at = 0;
  let out = "";
  c.lines.forEach((l, li) => {
    l.words.forEach((w, wi) => {
      const sep = wi === 0 ? (li === 0 ? "" : "\\N") : " ";
      const a = Math.max(at, cs(w.start));
      const b = Math.max(a, cs(w.end));
      if (a > at) {
        out += `{${tag}${a - at}}${sep}`;
      } else out += sep;
      const extra = mode === "three" ? `\\1c${cur}\\t(${b * 10},${b * 10 + 1},\\1c${spoken})` : "";
      out += `{${tag}${b - a}${extra}}${assEscape(w.text)}`;
      at = b;
    });
  });
  return out;
}

export function toASS(captions: readonly Caption[], opts: AssOptions = {}): string {
  const style = opts.styleName ?? "Karaoke";
  const events = captions.map((c) => {
    const startCs = Math.round(c.start * 100);
    const endCs = Math.max(startCs + 1, Math.round(c.end * 100));
    return `Dialogue: 0,${clock(startCs * 10, ".", 2)},${clock(endCs * 10, ".", 2)},${style},,0,0,0,,${assKaraokeText(c, opts)}`;
  });
  return `${assHeader(opts)}\n${events.join("\n")}\n`;
}
