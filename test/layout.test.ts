import assert from "node:assert/strict";
import { test } from "node:test";
import { endsSentence, graphemeLength, layoutCaptions, synthesizeWords, type Word } from "../src/index.js";

/** Words of the text, one every `step` seconds, each `dur` long. */
function even(text: string, step = 0.3, dur = 0.25, t0 = 0): Word[] {
  return text.split(" ").map((w, i) => ({ text: w, start: t0 + i * step, end: t0 + i * step + dur }));
}
const texts = (caps: ReturnType<typeof layoutCaptions>) => caps.map((c) => c.lines.map((l) => l.text));

test("graphemeLength counts what a reader sees", () => {
  assert.equal(graphemeLength("abc"), 3);
  assert.equal(graphemeLength("é"), 1);
  assert.equal(graphemeLength("👍🏽!"), 2);
  assert.equal(graphemeLength(""), 0);
});

test("endsSentence", () => {
  for (const s of ["end.", "why?", "wow!", "so…", "“done.”", "(yes.)", "終わり。"]) assert.equal(endsSentence(s), true, s);
  for (const s of ["comma,", "3.5", "word", "e.g"]) assert.equal(endsSentence(s), false, s);
});

test("lines fit the width and are balanced", () => {
  const caps = layoutCaptions(even("one two three four five six seven eight nine ten eleven"), { maxWidth: 30, maxLineDuration: 99, maxBlockDuration: 99 });
  assert.deepEqual(texts(caps), [["one two three four five six", "seven eight nine ten eleven"]]);
  for (const l of caps[0]!.lines) assert.ok(l.width <= 30);
});

test("a block ends when its words no longer fit in maxLines lines", () => {
  const caps = layoutCaptions(even("aaaa bbbb cccc dddd eeee ffff"), { maxWidth: 9, maxLines: 2, maxLineDuration: 99, maxBlockDuration: 99 });
  assert.deepEqual(texts(caps), [["aaaa bbbb", "cccc dddd"], ["eeee ffff"]]);
  const three = layoutCaptions(even("aaaa bbbb cccc dddd eeee ffff"), { maxWidth: 9, maxLines: 3, maxLineDuration: 99, maxBlockDuration: 99 });
  assert.deepEqual(texts(three), [["aaaa bbbb", "cccc dddd", "eeee ffff"]]);
});

test("a long pause ends the block, a short pause ends the line", () => {
  const words = [...even("one two", 0.3, 0.25), ...even("three four", 0.3, 0.25, 1.0), ...even("five six", 0.3, 0.25, 2.5)];
  const caps = layoutCaptions(words);
  assert.deepEqual(texts(caps), [["one two", "three four"], ["five six"]]);
});

test("sentence ends: a new block by default, a new line or nothing on request", () => {
  const words = even("Hi there. How are you?");
  assert.deepEqual(texts(layoutCaptions(words)), [["Hi there."], ["How are you?"]]);
  assert.deepEqual(texts(layoutCaptions(words, { sentenceBreak: "line" })), [["Hi there.", "How are you?"]]);
  assert.deepEqual(texts(layoutCaptions(words, { sentenceBreak: "none" })), [["Hi there. How are you?"]]);
});

test("time limits: a line never spans more than maxLineDuration, a block not more than maxBlockDuration", () => {
  const slow = even("a b c d e f", 1, 0.9);
  assert.deepEqual(texts(layoutCaptions(slow, { maxLineDuration: 2, maxLines: 3, maxBlockDuration: 99 })), [["a b", "c d", "e f"]]);
  assert.deepEqual(texts(layoutCaptions(slow, { maxLineDuration: 99, maxBlockDuration: 2.5 })), [["a b"], ["c d"], ["e f"]]);
});

test("a word wider than the line gets a line of its own", () => {
  const caps = layoutCaptions(even("a supercalifragilistic b"), { maxWidth: 10 });
  assert.deepEqual(texts(caps), [["a", "supercalifragilistic"], ["b"]]);
});

test("a full block ends after a clause in its second half rather than mid-phrase", () => {
  const caps = layoutCaptions(even("we break lines here, then keep going with more words"), { maxWidth: 20, maxLines: 1, maxLineDuration: 99, maxBlockDuration: 99 });
  assert.deepEqual(texts(caps)[0], ["we break lines here,"]);
});

test("lines prefer to end after a clause when the line is full enough", () => {
  const words = even("first we clean them, then we lay them out");
  const caps = layoutCaptions(words, { maxWidth: 26, maxLineDuration: 99, maxBlockDuration: 99 });
  assert.deepEqual(texts(caps), [["first we clean them,", "then we lay them out"]]);
  const off = layoutCaptions(words, { maxWidth: 26, maxLineDuration: 99, maxBlockDuration: 99, clauseBreak: 2 });
  assert.equal(off.length, 1);
});

test("a short tail of a phrase is not left alone: words move over from the full block before it", () => {
  // without the fix the last block would be just "open."
  const words = even("keeping time with the voice and exporting files an editor can open.");
  const caps = layoutCaptions(words, { maxWidth: 28, maxLineDuration: 99, maxBlockDuration: 99, clauseBreak: 2 });
  const last = caps[caps.length - 1]!;
  assert.ok(last.words.length >= 2, last.text);
  assert.ok(graphemeLength(last.text) >= 0.4 * 28 || caps[caps.length - 2]!.words.length < 3);
  assert.deepEqual(caps.flatMap((c) => c.words.map((w) => w.index)), words.map((_, i) => i), "every word once, in order");
});

test("display times: linger after the last word, cut at the next block", () => {
  const caps = layoutCaptions([...even("a b.", 0.3, 0.2), ...even("c d.", 0.3, 0.2, 0.8)], { linger: 1 });
  assert.equal(caps[0]!.start, 0);
  assert.equal(caps[0]!.end, 0.8);
  assert.ok(Math.abs(caps[1]!.end - (1.1 + 0.2 + 1)) < 1e-9);
  const zero = layoutCaptions(even("a"), { linger: 0 });
  assert.equal(zero[0]!.end, 0.25);
});

test("a custom measure is used for widths", () => {
  const wide = (s: string) => [...s].reduce((n, ch) => n + (ch === "W" ? 3 : 1), 0);
  const caps = layoutCaptions(even("WWW aaa bbb"), { maxWidth: 12, measure: wide, maxLines: 3 });
  assert.deepEqual(texts(caps), [["WWW", "aaa bbb"]]);
  assert.equal(caps[0]!.lines[0]!.width, 9);
});

test("caption fields: indices, text, line times", () => {
  const caps = layoutCaptions(even("one two. three"));
  assert.equal(caps.length, 2);
  assert.equal(caps[1]!.index, 1);
  assert.equal(caps[0]!.text, "one two.");
  assert.deepEqual(caps[1]!.words.map((w) => w.index), [2]);
  assert.equal(caps[0]!.lines[0]!.start, 0);
  assert.equal(caps[0]!.lines[0]!.end, 0.55);
  assert.deepEqual(layoutCaptions([]), []);
});

test("every word appears exactly once and every line fits, on a long synthetic text", () => {
  const text = Array.from({ length: 40 }, (_, i) => `sentence ${i} has some words, a comma and an end${i % 3 ? "." : ""}`).join(" ");
  const words = synthesizeWords(text, { seed: 5 });
  for (const maxLines of [1, 2, 3]) {
    const caps = layoutCaptions(words, { maxLines, maxWidth: 30 });
    assert.deepEqual(caps.flatMap((c) => c.words.map((w) => w.index)), words.map((_, i) => i));
    for (const c of caps) {
      assert.ok(c.lines.length <= maxLines);
      for (const l of c.lines) assert.ok(l.width <= 30 || l.words.length === 1);
      assert.ok(c.end >= c.start);
    }
    for (let i = 1; i < caps.length; i++) assert.ok(caps[i]!.start >= caps[i - 1]!.end - 1e-9, "no overlapping captions");
  }
});
