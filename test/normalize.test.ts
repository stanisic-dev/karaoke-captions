import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fromAny,
  fromElevenLabs,
  fromWhisper,
  isPunctuation,
  normalizeWords,
  synthesizeWords,
  toElevenLabsAlignment,
  toWhisperJson,
  type Word,
} from "../src/index.js";

const W = (text: string, start: number, end: number): Word => ({ text, start, end });

test("ElevenLabs characters are grouped into words at whitespace", () => {
  const chars = [..."Hi  there,\nyou"];
  const starts = chars.map((_, i) => i * 0.1);
  const ends = chars.map((_, i) => i * 0.1 + 0.08);
  const words = fromElevenLabs({ characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends });
  assert.deepEqual(
    words.map((w) => w.text),
    ["Hi", "there,", "you"],
  );
  assert.equal(words[0]!.start, 0);
  assert.ok(Math.abs(words[0]!.end - 0.18) < 1e-9);
  assert.ok(Math.abs(words[1]!.start - 0.4) < 1e-9);
  assert.ok(Math.abs(words[1]!.end - 0.98) < 1e-9);
});

test("ElevenLabs: the whole response with an `alignment` field works too, and bad input is refused", () => {
  const a = { characters: ["o", "k"], character_start_times_seconds: [1, 1.1], character_end_times_seconds: [1.1, 1.3] };
  assert.deepEqual(fromElevenLabs({ alignment: a }), [W("ok", 1, 1.3)]);
  assert.throws(() => fromElevenLabs({ ...a, character_end_times_seconds: [1] }), RangeError);
  assert.throws(() => fromElevenLabs({ characters: "ok" } as never), TypeError);
});

test("ElevenLabs: a character whose end is earlier than the one before keeps the word end", () => {
  const w = fromElevenLabs({ characters: ["a", "b"], character_start_times_seconds: [0, 0.1], character_end_times_seconds: [0.5, 0.2] });
  assert.deepEqual(w, [W("ab", 0, 0.5)]);
});

test("Whisper: segments[].words[], a top-level words[] and a bare array give the same words", () => {
  const ws = [
    { word: " Hello", start: 0, end: 0.4 },
    { word: " world.", start: 0.5, end: 0.9 },
  ];
  const expect = [W("Hello", 0, 0.4), W("world.", 0.5, 0.9)];
  assert.deepEqual(fromWhisper({ segments: [{ words: ws.slice(0, 1) }, { words: ws.slice(1) }, {}] }), expect);
  assert.deepEqual(fromWhisper({ words: ws }), expect);
  assert.deepEqual(fromWhisper(ws), expect);
  assert.deepEqual(fromWhisper([{ text: "Hey", start: 1, end: 2 }]), [W("Hey", 1, 2)]);
  assert.throws(() => fromWhisper({} as never), TypeError);
});

test("Whisper: a token without a leading space continues the word before it, but only in spaced output", () => {
  const spaced = [
    { word: " Qu", start: 0, end: 0.1 },
    { word: "é", start: 0.1, end: 0.2 },
    { word: " tal", start: 0.25, end: 0.5 },
    { word: "?", start: 0.5, end: 0.5 },
  ];
  assert.deepEqual(fromWhisper(spaced), [W("Qué", 0, 0.2), W("tal?", 0.25, 0.5)]);
  // the OpenAI API style: no spaces anywhere, every token is a word
  const api = [
    { word: "Hello", start: 0, end: 0.3 },
    { word: "there", start: 0.35, end: 0.6 },
  ];
  assert.deepEqual(fromWhisper(api), [W("Hello", 0, 0.3), W("there", 0.35, 0.6)]);
});

test("fromAny detects the format", () => {
  const words = synthesizeWords("One two three.", { seed: 3 });
  const el = toElevenLabsAlignment(words);
  const near = (a: Word[], b: Word[]) => {
    assert.deepEqual(a.map((w) => w.text), b.map((w) => w.text));
    a.forEach((w, i) => {
      assert.ok(Math.abs(w.start - b[i]!.start) < 0.002);
      assert.ok(Math.abs(w.end - b[i]!.end) < 0.002);
    });
  };
  near(fromAny(el), words);
  near(fromAny({ alignment: el }), words);
  near(fromAny(toWhisperJson(words)), words);
  near(fromAny(toWhisperJson(words).segments![0]!.words), words);
  near(fromAny(words), words);
  near(fromAny({ words: toWhisperJson(words).segments![0]!.words }), words);
  assert.deepEqual(fromAny([]), []);
  assert.throws(() => fromAny(42), TypeError);
  assert.throws(() => fromAny({ foo: 1 }), TypeError);
  assert.throws(() => fromAny(null), TypeError);
});

test("punctuation: closing marks join the word before, opening marks the word after, symbols stay words", () => {
  const words = normalizeWords([
    W("“", 0, 0),
    W("¿", 0.01, 0.01),
    W("Ready", 0.05, 0.3),
    W("?", 0.3, 0.31),
    W("”", 0.31, 0.32),
    W("Rock", 0.5, 0.7),
    W("&", 0.72, 0.8),
    W("roll", 0.82, 1.0),
    W("—", 1.0, 1.05),
    W("(", 1.1, 1.1),
    W("live", 1.12, 1.4),
    W(")", 1.4, 1.4),
    W(",", 1.4, 1.4),
  ]);
  assert.deepEqual(
    words.map((w) => w.text),
    ["“¿Ready?”", "Rock", "&", "roll", "—", "(live),"],
  );
  assert.equal(words[0]!.start, 0, "the opening mark brings its start along");
  assert.ok(Math.abs(words[0]!.end - 0.32) < 1e-9);
});

test("punctuation: a closing mark with nothing before it opens the next word; a trailing opening mark is dropped", () => {
  assert.deepEqual(
    normalizeWords([W(".", 0, 0.1), W("Hi", 0.1, 0.3), W("(", 0.4, 0.4)]).map((w) => w.text),
    [".Hi"],
  );
  assert.deepEqual(normalizeWords([W("(", 0, 0), W("«", 0, 0)]), []);
});

test("isPunctuation", () => {
  assert.equal(isPunctuation(","), true);
  assert.equal(isPunctuation("—"), true);
  assert.equal(isPunctuation("…!"), true);
  assert.equal(isPunctuation("a,"), false);
  assert.equal(isPunctuation("42"), false);
});

test("cleaning: empty, non-finite and swapped times; whitespace and NFC", () => {
  const words = normalizeWords([
    W("  ", 0, 1),
    W("ok", Number.NaN, 1),
    W("été", 2, 1.5), // decomposed "été", end before start
    { text: "two\n words", start: -1, end: 0.2 },
    { text: undefined as never, start: 0, end: 1 },
  ]);
  assert.deepEqual(words, [W("two words", 0, 0.2), W("été", 1.5, 2)]);
  assert.equal(words[1]!.text.length, 3, "NFC");
});

test("overlaps are cut at the later word's start; equal starts share the time", () => {
  const cut = normalizeWords([W("a", 0, 1), W("b", 0.6, 1.2)]);
  assert.deepEqual(cut, [W("a", 0, 0.6), W("b", 0.6, 1.2)]);
  const same = normalizeWords([W("a", 1, 2), W("b", 1, 1.4)]);
  assert.deepEqual(same, [W("a", 1, 1.2), W("b", 1.2, 1.4)]);
  const inside = normalizeWords([W("a", 0, 3), W("b", 1, 1.5)]);
  assert.deepEqual(inside, [W("a", 0, 1), W("b", 1, 1.5)]);
  const zeroAtSameStart = normalizeWords([W("a", 1, 1), W("b", 1, 1)], { minWordDuration: 0 });
  assert.deepEqual(zeroAtSameStart, [W("a", 1, 1), W("b", 1, 1)]);
});

test("unsorted input is sorted, stably", () => {
  const words = normalizeWords([W("c", 2, 2.5), W("a", 0, 0.5), W("b", 1, 1.5)]);
  assert.deepEqual(words.map((w) => w.text), ["a", "b", "c"]);
});

test("zero-length words get the minimum duration, but never run into the next word", () => {
  const words = normalizeWords([W("a", 0, 0), W("b", 0.02, 0.3), W("c", 1, 1)]);
  assert.deepEqual(words, [W("a", 0, 0.02), W("b", 0.02, 0.3), W("c", 1, 1.04)]);
  const custom = normalizeWords([W("a", 0, 0)], { minWordDuration: 0.25 });
  assert.deepEqual(custom, [W("a", 0, 0.25)]);
});
