// Plausible, fully synthetic word timings for a text, and the same timings written in the ElevenLabs and
// Whisper formats. Used by the tests and the demo; nothing here comes from real audio.

import type { ElevenLabsAlignment, WhisperJson, Word } from "./normalize.js";
import { endsSentence } from "./layout.js";

export interface SynthOptions {
  /** average speaking rate. Default 2.6 words per second */
  wordsPerSecond?: number;
  /** seconds of silence before the first word. Default 0.3 */
  startAt?: number;
  /** extra pause after , ; : (seconds). Default 0.18 */
  commaPause?: number;
  /** extra pause after . ! ? (seconds). Default 0.5 */
  sentencePause?: number;
  /** ± random share of each duration. Default 0.15 */
  jitter?: number;
  seed?: number;
}

/** Small deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rough syllable count: groups of vowels (Latin, with accents), at least 1. */
export function syllables(word: string): number {
  const m = word.toLowerCase().match(/[aeiouyàáâäåèéêëìíîïòóôöùúûüæœ]+/gu);
  return Math.max(1, m ? m.length : Math.ceil(Array.from(word).length / 3));
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function synthesizeWords(text: string, opts: SynthOptions = {}): Word[] {
  const wps = opts.wordsPerSecond ?? 2.6;
  const jitter = opts.jitter ?? 0.15;
  const rnd = prng(opts.seed ?? 1);
  const tokens = text.split(/\s+/u).filter(Boolean);
  const syl = tokens.map(syllables);
  const mean = syl.reduce((s, x) => s + x, 0) / Math.max(1, syl.length);
  let t = opts.startAt ?? 0.3;
  return tokens.map((text, i) => {
    const slot = (1 / wps) * (0.45 + 0.55 * (syl[i]! / mean)) * (1 + (rnd() * 2 - 1) * jitter);
    const start = t;
    const end = start + slot * 0.86;
    t = start + slot;
    if (endsSentence(text)) t += opts.sentencePause ?? 0.5;
    else if (/[,;:]$/u.test(text)) t += opts.commaPause ?? 0.18;
    return { text, start: r3(start), end: r3(end) };
  });
}

/** Write words as an ElevenLabs character alignment: each character gets an equal share of its word,
 *  the space between two words spans the gap. */
export function toElevenLabsAlignment(words: readonly Word[]): ElevenLabsAlignment {
  const out: ElevenLabsAlignment = { characters: [], character_start_times_seconds: [], character_end_times_seconds: [] };
  words.forEach((w, i) => {
    if (i > 0) {
      const prevEnd = words[i - 1]!.end;
      out.characters.push(" ");
      out.character_start_times_seconds.push(r3(prevEnd));
      out.character_end_times_seconds.push(r3(w.start));
    }
    const chars = Array.from(w.text);
    const step = (w.end - w.start) / chars.length;
    chars.forEach((c, k) => {
      out.characters.push(c);
      out.character_start_times_seconds.push(r3(w.start + k * step));
      out.character_end_times_seconds.push(r3(w.start + (k + 1) * step));
    });
  });
  return out;
}

export interface WhisperSynthOptions {
  /** Emit trailing punctuation as its own zero-length token, as some Whisper builds do. Default false. */
  splitPunctuation?: boolean;
}

/** Write words as Whisper JSON: one segment per sentence, words with a leading space. */
export function toWhisperJson(words: readonly Word[], opts: WhisperSynthOptions = {}): WhisperJson {
  const segments: { start: number; end: number; text: string; words: { word: string; start: number; end: number }[] }[] = [];
  let cur: (typeof segments)[number] | null = null;
  for (const w of words) {
    if (!cur) {
      cur = { start: w.start, end: w.end, text: "", words: [] };
      segments.push(cur);
    }
    const m = opts.splitPunctuation ? /^(.*?[^\p{P}])([\p{P}]+)$/u.exec(w.text) : null;
    if (m) {
      cur.words.push({ word: " " + m[1], start: w.start, end: w.end });
      cur.words.push({ word: m[2]!, start: w.end, end: w.end });
    } else cur.words.push({ word: " " + w.text, start: w.start, end: w.end });
    cur.text += " " + w.text;
    cur.end = w.end;
    if (endsSentence(w.text)) cur = null;
  }
  return { segments };
}
