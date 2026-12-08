// Group words into caption blocks of a few lines. A block ends at a long pause, at the end of a sentence, when it
// gets too long in time, or when its words no longer fit in maxLines lines. Inside a block the lines are balanced
// (similar widths, preferably ending after a clause), and a short pause always ends a line.

import type { Word } from "./normalize.js";

export interface LayoutOptions {
  /** Width budget for one line, in the units `measure` returns. Default 32 (characters with the default measure). */
  maxWidth?: number;
  /** Width of a piece of text. Default: number of user-perceived characters (graphemes). */
  measure?: (text: string) => number;
  /** Lines per caption block. Default 2. */
  maxLines?: number;
  /** A line never spans more than this many seconds (first word start to last word end). Default 3.5. */
  maxLineDuration?: number;
  /** A block never spans more than this many seconds. Default 7. */
  maxBlockDuration?: number;
  /** A silence this long (seconds) ends the block. Default 0.7. */
  pauseBreak?: number;
  /** A silence this long (seconds) starts a new line. Default 0.35. */
  linePause?: number;
  /** What the end of a sentence (. ! ? …) does. Default "block". */
  sentenceBreak?: "block" | "line" | "none";
  /** Prefer ending a line after , ; : when the line is at least this full (0–1). Above 1 turns it off. Default 0.6. */
  clauseBreak?: number;
  /** Seconds a block stays on screen after its last word, cut at the next block. Default 0.6. */
  linger?: number;
}

export interface CaptionWord extends Word {
  /** position in the input word list */
  index: number;
}
export interface CaptionLine {
  words: CaptionWord[];
  text: string;
  start: number;
  end: number;
  width: number;
}
export interface Caption {
  index: number;
  /** first word start */
  start: number;
  /** display end: last word end + linger, never past the next caption's start */
  end: number;
  lines: CaptionLine[];
  words: CaptionWord[];
  text: string;
}

const SENTENCE_END = /[.!?…。！？]["'”’»)\]]*$/u;
const CLAUSE_END = /[,;:，；：、]["'”’»)\]]*$/u;

/** Does this word end a sentence? */
export function endsSentence(text: string): boolean {
  return SENTENCE_END.test(text);
}

let segmenter: { segment(s: string): Iterable<unknown> } | null | undefined;
/** Number of user-perceived characters (an emoji or "é" made of two code points counts once). */
export function graphemeLength(text: string): number {
  if (segmenter === undefined) {
    const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<unknown> } }).Segmenter;
    segmenter = Seg ? new Seg(undefined, { granularity: "grapheme" }) : null;
  }
  if (!segmenter) return Array.from(text).length;
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

interface Ctx {
  maxWidth: number;
  measure: (text: string) => number;
  maxLines: number;
  maxLineDur: number;
  linePause: number;
  sentenceBreak: "block" | "line" | "none";
  clauseBreak: number;
}

const joinText = (ws: readonly Word[]) => ws.map((w) => w.text).join(" ");

/** Must a line end after word i (a pause or, in "line" mode, a sentence end)? */
function hardLineBreak(ws: readonly Word[], i: number, c: Ctx): boolean {
  const next = ws[i + 1];
  if (!next) return false;
  return next.start - ws[i]!.end >= c.linePause || (c.sentenceBreak === "line" && endsSentence(ws[i]!.text));
}

/**
 * Split one block into at most maxLines lines, as evenly as possible: minimise the squared unused width of every
 * line, with a bonus for ending a line after a clause (, ; :). A line must fit the width and the time limit
 * (a single word that is too wide gets a line of its own) and must end at every hard line break.
 * Returns null when the words do not fit.
 */
function breakLines(ws: readonly Word[], c: Ctx): number[] | null {
  const n = ws.length;
  const best: number[] = new Array(n + 1).fill(Infinity);
  const lines: number[] = new Array(n + 1).fill(0);
  const from: number[] = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      // a hard break inside [i, j) makes this and every longer line impossible
      if (i < j - 1 && hardLineBreak(ws, i, c)) break;
      if (best[i] === Infinity || lines[i]! + 1 > c.maxLines) continue;
      const seg = ws.slice(i, j);
      const width = c.measure(joinText(seg));
      const single = j - i === 1;
      if (!single && (width > c.maxWidth || seg[seg.length - 1]!.end - seg[0]!.start > c.maxLineDur)) break;
      const slack = Math.max(0, c.maxWidth - width);
      let cost = slack * slack;
      if (j < n && CLAUSE_END.test(ws[j - 1]!.text) && width >= c.clauseBreak * c.maxWidth) cost -= c.maxWidth * c.maxWidth * 0.15;
      const total = best[i]! + cost;
      if (total < best[j]!) {
        best[j] = total;
        lines[j] = lines[i]! + 1;
        from[j] = i;
      }
    }
  }
  if (best[n] === Infinity) return null;
  const starts: number[] = [];
  for (let j = n; j > 0; j = from[j]!) starts.unshift(from[j]!);
  return starts;
}

export function layoutCaptions(words: readonly Word[], opts: LayoutOptions = {}): Caption[] {
  const c: Ctx = {
    maxWidth: opts.maxWidth ?? 32,
    measure: opts.measure ?? graphemeLength,
    maxLines: Math.max(1, opts.maxLines ?? 2),
    maxLineDur: opts.maxLineDuration ?? 3.5,
    linePause: opts.linePause ?? 0.35,
    sentenceBreak: opts.sentenceBreak ?? "block",
    clauseBreak: opts.clauseBreak ?? 0.6,
  };
  const maxBlockDur = opts.maxBlockDuration ?? 7;
  const pauseBreak = opts.pauseBreak ?? 0.7;
  const linger = opts.linger ?? 0.6;

  // 1. blocks: grow while the words still fit in maxLines lines; remember why each block closed
  const all: CaptionWord[] = words.map((w, index) => ({ text: w.text, start: w.start, end: w.end, index }));
  const blocks: { words: CaptionWord[]; full: boolean }[] = [];
  let cur: CaptionWord[] = [];
  for (const w of all) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const hard =
        w.start - prev.end >= pauseBreak ||
        (c.sentenceBreak === "block" && endsSentence(prev.text)) ||
        w.end - cur[0]!.start > maxBlockDur;
      const full = !hard && !breakLines([...cur, w], c);
      if (hard) {
        blocks.push({ words: cur, full: false });
        cur = [];
      } else if (full) {
        // a full block ends better after a clause in its second half than in the middle of a phrase
        let k = cur.length - 2;
        while (k >= 0 && !CLAUSE_END.test(cur[k]!.text)) k--;
        if (k >= 0 && k + 1 >= cur.length / 2 && breakLines([...cur.slice(k + 1), w], c)) {
          blocks.push({ words: cur.slice(0, k + 1), full: false });
          cur = cur.slice(k + 1);
        } else {
          blocks.push({ words: cur, full: true });
          cur = [];
        }
      }
    }
    cur.push(w);
  }
  if (cur.length) blocks.push({ words: cur, full: false });

  // 2. no lonely tail: if a block closed only because it was full and the next block is a short end of a phrase
  //    ("open."), move words over until the tail reads as a phrase of its own
  for (let i = 0; i + 1 < blocks.length; i++) {
    const a = blocks[i]!;
    const b = blocks[i + 1]!;
    if (!a.full || b.full) continue;
    while (a.words.length >= 3 && c.measure(joinText(b.words)) < 0.4 * c.maxWidth) {
      const moved = [a.words[a.words.length - 1]!, ...b.words];
      if (!breakLines(moved, c)) break;
      a.words = a.words.slice(0, -1);
      b.words = moved;
    }
  }

  // 3. lines and display times
  return blocks.map((blk, i) => {
    const ws = blk.words;
    const starts = breakLines(ws, c) ?? ws.map((_, k) => k); // a block always fits; the fallback is a guard
    const ls = starts.map((s, k) => ws.slice(s, starts[k + 1] ?? ws.length));
    const start = ws[0]!.start;
    const last = ws[ws.length - 1]!.end;
    const next = blocks[i + 1]?.words[0]?.start ?? Infinity;
    const end = Math.max(last, Math.min(last + linger, next));
    const cl = ls.map((lw) => {
      const text = joinText(lw);
      return { words: lw, text, start: lw[0]!.start, end: lw[lw.length - 1]!.end, width: c.measure(text) };
    });
    return { index: i, start, end, lines: cl, words: ws, text: cl.map((l) => l.text).join("\n") };
  });
}
