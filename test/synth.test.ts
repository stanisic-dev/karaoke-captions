import assert from "node:assert/strict";
import { test } from "node:test";
import { captionsFrom, fromElevenLabs, fromWhisper, prng, syllables, synthesizeWords, toElevenLabsAlignment, toWhisperJson } from "../src/index.js";
import { samples } from "../tools/make-samples.js";

test("prng is deterministic and in [0, 1)", () => {
  const a = prng(42);
  const b = prng(42);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, () => b()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notEqual(prng(1)(), prng(2)());
});

test("syllables", () => {
  assert.equal(syllables("captions"), 2);
  assert.equal(syllables("a"), 1);
  assert.equal(syllables("rhythm"), 1);
  assert.equal(syllables("SRT"), 1);
  assert.equal(syllables("français"), 2);
  assert.equal(syllables("тест"), 2, "no Latin vowels: by length");
});

test("synthesizeWords: ordered, non-overlapping, roughly the requested rate, pauses at punctuation", () => {
  const words = synthesizeWords("one two three four five six seven eight nine ten", { wordsPerSecond: 2, startAt: 1, jitter: 0 });
  assert.equal(words[0]!.start, 1);
  for (let i = 1; i < words.length; i++) assert.ok(words[i]!.start >= words[i - 1]!.end);
  const rate = words.length / (words[words.length - 1]!.end - words[0]!.start);
  assert.ok(rate > 1.8 && rate < 2.4, String(rate));
  const p = synthesizeWords("a, b. c d", { jitter: 0, commaPause: 0.3, sentencePause: 0.7 });
  const gap = (i: number) => p[i + 1]!.start - p[i]!.end;
  assert.ok(gap(0) > gap(2) + 0.25);
  assert.ok(gap(1) > gap(2) + 0.65);
  assert.deepEqual(synthesizeWords("same text", { seed: 9 }), synthesizeWords("same text", { seed: 9 }));
  assert.deepEqual(synthesizeWords("   "), []);
});

test("round trip through both formats gives the words back", () => {
  const words = synthesizeWords("Café, crème — ¿sí? “Yes.” 🚀 done!", { seed: 4 });
  const close = (a: typeof words) => {
    assert.deepEqual(a.map((w) => w.text), words.map((w) => w.text));
    a.forEach((w, i) => assert.ok(Math.abs(w.start - words[i]!.start) < 0.002 && Math.abs(w.end - words[i]!.end) < 0.002));
  };
  close(fromElevenLabs(toElevenLabsAlignment(words)));
  close(fromWhisper(toWhisperJson(words)));
  close(fromWhisper(toWhisperJson(words, { splitPunctuation: true })));
  const segs = toWhisperJson(words).segments!;
  assert.ok(segs.length >= 3, "one segment per sentence");
  assert.ok(toWhisperJson(words, { splitPunctuation: true }).segments![0]!.words!.some((w) => w.word === ","));
});

test("the demo samples are what tools/make-samples.ts produces, and lay out cleanly", () => {
  const s = samples();
  for (const [name, text] of Object.entries(s)) {
    const caps = captionsFrom(JSON.parse(text));
    assert.ok(caps.length >= 5, name);
    for (const c of caps) for (const l of c.lines) assert.ok(l.width <= 32 || l.words.length === 1, l.text);
  }
});
