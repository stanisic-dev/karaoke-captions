// Turn word timings from different speech tools into one clean list: {text, start, end} in seconds,
// sorted, non-overlapping, with punctuation glued to the word it belongs to.

export interface Word {
  text: string;
  /** seconds */
  start: number;
  /** seconds, >= start */
  end: number;
}

/** ElevenLabs `/with-timestamps` alignment: one entry per character, spaces included. */
export interface ElevenLabsAlignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** Whisper-style word timestamps (openai-whisper, faster-whisper, whisper.cpp JSON, the OpenAI API). */
export interface WhisperWord {
  word?: string;
  text?: string;
  start: number;
  end: number;
}
export interface WhisperJson {
  segments?: { words?: WhisperWord[] }[];
  words?: WhisperWord[];
}

export interface NormalizeOptions {
  /** Words shorter than this are stretched (never into the next word). Default 0.04 s. */
  minWordDuration?: number;
}

const PUNCT_ONLY = /^[\p{P}\p{S}]+$/u;
/** Marks that belong to the word before them: , . ! ? ; : … % ) ] » ” and their CJK forms. */
const CLOSING = /^[\p{Pe}\p{Pf}.,!?;:…%‰'"、。，！？；：]+$/u;
/** Marks that belong to the word after them: ( [ « “ ¿ ¡ */
const OPENING = /^[\p{Ps}\p{Pi}¿¡]+$/u;
const SPACE = /\s/u;

/** True when a token is only punctuation or symbols, like "," or "—" or "&". */
export function isPunctuation(text: string): boolean {
  return PUNCT_ONLY.test(text);
}

/** Group an ElevenLabs character alignment into words. Accepts the alignment object or the whole response. */
export function fromElevenLabs(input: ElevenLabsAlignment | { alignment: ElevenLabsAlignment }, opts: NormalizeOptions = {}): Word[] {
  const a = "alignment" in input ? input.alignment : input;
  const chars = a.characters;
  const starts = a.character_start_times_seconds;
  const ends = a.character_end_times_seconds;
  if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) throw new TypeError("not an ElevenLabs alignment");
  if (chars.length !== starts.length || chars.length !== ends.length) throw new RangeError("alignment arrays differ in length");
  const words: Word[] = [];
  let cur: Word | null = null;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (SPACE.test(c)) {
      cur = null;
      continue;
    }
    const s = starts[i]!;
    const e = ends[i]!;
    if (!cur) {
      cur = { text: c, start: s, end: e };
      words.push(cur);
    } else {
      cur.text += c;
      cur.end = Math.max(cur.end, e);
    }
  }
  return normalizeWords(words, opts);
}

/** Collect Whisper word timestamps from `segments[].words[]` (or a top-level `words[]`). */
export function fromWhisper(input: WhisperJson | WhisperWord[], opts: NormalizeOptions = {}): Word[] {
  let list: WhisperWord[];
  if (Array.isArray(input)) list = input;
  else if (Array.isArray(input.segments)) list = input.segments.flatMap((s) => s.words ?? []);
  else if (Array.isArray(input.words)) list = input.words;
  else throw new TypeError("no segments[].words[] or words[] in the input");
  const tokens = list.map((w) => ({ text: String(w.word ?? w.text ?? ""), start: w.start, end: w.end }));
  // openai-whisper and faster-whisper start every new word with a space, so a token without one continues
  // the word before it ("Qu" + "é"). The OpenAI API and whisper.cpp JSON have no spaces at all: no gluing there.
  const spaced = tokens.some((t) => /^\s/u.test(t.text));
  const merged: Word[] = [];
  for (const t of tokens) {
    const prev = merged[merged.length - 1];
    if (spaced && prev && t.text && !/^\s/u.test(t.text) && Number.isFinite(t.start) && Number.isFinite(t.end)) {
      prev.text += t.text;
      prev.end = Math.max(prev.end, t.end);
    } else merged.push({ ...t });
  }
  return normalizeWords(merged, opts);
}

/** Detect the format and normalise. */
export function fromAny(input: unknown, opts: NormalizeOptions = {}): Word[] {
  if (Array.isArray(input)) {
    return input.length && typeof input[0] === "object" && input[0] !== null && "word" in input[0]
      ? fromWhisper(input as WhisperWord[], opts)
      : normalizeWords(input as Word[], opts);
  }
  if (input && typeof input === "object") {
    if ("alignment" in input || "characters" in input) return fromElevenLabs(input as ElevenLabsAlignment, opts);
    if ("segments" in input || "words" in input) return fromWhisper(input as WhisperJson, opts);
  }
  throw new TypeError("unknown timestamp format");
}

/**
 * Clean a word list:
 * - text trimmed, whitespace collapsed, Unicode NFC; empty words and non-finite times dropped;
 * - end < start is swapped; negative times are clamped to 0;
 * - closing punctuation tokens ("," "." "?" "”") are glued to the previous word, opening ones ("¿" "“" "(") to
 *   the next; other symbol tokens ("&" "—" "+") stay words of their own;
 * - sorted by start; overlaps are cut at the later word's start (two words starting together share the time);
 * - words shorter than `minWordDuration` are stretched, but never past the next word's start.
 */
export function normalizeWords(input: readonly Word[], opts: NormalizeOptions = {}): Word[] {
  const minDur = opts.minWordDuration ?? 0.04;
  const raw: Word[] = [];
  for (const w of input) {
    const text = String(w.text ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();
    let start = Number(w.start);
    let end = Number(w.end);
    if (!text || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end < start) [start, end] = [end, start];
    raw.push({ text, start: Math.max(0, start), end: Math.max(0, end) });
  }
  // stable sort by start time
  const sorted = raw.map((w, i) => ({ w, i })).sort((a, b) => a.w.start - b.w.start || a.i - b.i).map((x) => x.w);

  // punctuation
  const words: Word[] = [];
  let pendingOpen: Word | null = null;
  for (const w of sorted) {
    const prev = words[words.length - 1];
    const closing = CLOSING.test(w.text);
    if (closing || OPENING.test(w.text)) {
      if (!closing || !prev) {
        pendingOpen = pendingOpen
          ? { text: pendingOpen.text + w.text, start: pendingOpen.start, end: Math.max(pendingOpen.end, w.end) }
          : { ...w };
      } else {
        prev.text += w.text;
        prev.end = Math.max(prev.end, w.end);
      }
      continue;
    }
    if (pendingOpen) {
      words.push({ text: pendingOpen.text + w.text, start: Math.min(pendingOpen.start, w.start), end: Math.max(w.end, pendingOpen.end) });
      pendingOpen = null;
    } else words.push({ ...w });
  }
  // a trailing opening mark with nothing after it is dropped

  // overlaps
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1]!;
    const cur = words[i]!;
    if (cur.start >= prev.end) continue;
    if (cur.start > prev.start) {
      prev.end = cur.start;
    } else {
      const b = cur.start + Math.max(0, Math.min(prev.end, cur.end) - cur.start) / 2;
      prev.end = b;
      cur.start = b;
      if (cur.end < b) cur.end = b;
    }
  }

  // minimum duration
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w.end - w.start >= minDur) continue;
    const limit = i + 1 < words.length ? words[i + 1]!.start : Infinity;
    w.end = Math.max(w.end, Math.min(w.start + minDur, limit));
  }
  return words;
}
