import assert from "node:assert/strict";
import { test } from "node:test";
import { captionAt, karaokeAt, layoutCaptions, wordProgress, wordStatus, type Word } from "../src/index.js";

const W = (text: string, start: number, end: number): Word => ({ text, start, end });

test("wordProgress and wordStatus around one word", () => {
  const w = W("go", 1, 2);
  assert.equal(wordProgress(w, 0.5), 0);
  assert.equal(wordProgress(w, 1), 0);
  assert.equal(wordProgress(w, 1.25), 0.25);
  assert.equal(wordProgress(w, 2), 1);
  assert.equal(wordStatus(w, 0.99), "upcoming");
  assert.equal(wordStatus(w, 1), "current");
  assert.equal(wordStatus(w, 1.999), "current");
  assert.equal(wordStatus(w, 2), "spoken");
});

test("a zero-length word is never current: it jumps from upcoming to spoken", () => {
  const z = W("!", 3, 3);
  assert.equal(wordStatus(z, 2.99), "upcoming");
  assert.equal(wordProgress(z, 2.99), 0);
  assert.equal(wordStatus(z, 3), "spoken");
  assert.equal(wordProgress(z, 3), 1);
});

const caps = layoutCaptions(
  [W("one", 0, 0.4), W("two", 0.5, 0.9), W("three.", 1, 1.4), W("four", 3, 3.5), W("five", 3.6, 4)],
  { linger: 0.5 },
);

test("captionAt finds the block on screen, with start inclusive and end exclusive", () => {
  assert.equal(caps.length, 2);
  assert.equal(captionAt(caps, -1), null);
  assert.equal(captionAt(caps, 0)?.index, 0);
  assert.equal(captionAt(caps, 1.89)?.index, 0);
  assert.equal(captionAt(caps, 1.9), null, "between blocks");
  assert.equal(captionAt(caps, 3)?.index, 1);
  assert.equal(captionAt(caps, 4.49)?.index, 1);
  assert.equal(captionAt(caps, 4.5), null);
  assert.equal(captionAt([], 1), null);
  // many blocks: binary search agrees with a linear scan
  const many = layoutCaptions(Array.from({ length: 200 }, (_, i) => W(`w${i}.`, i, i + 0.5)));
  for (let t = -1; t < 202; t += 0.37) {
    const linear = many.find((c) => t >= c.start && t < c.end) ?? null;
    assert.equal(captionAt(many, t), linear);
  }
});

test("karaokeAt marks spoken, current and upcoming words with progress", () => {
  const s = karaokeAt(caps, 0.7)!;
  assert.equal(s.caption.index, 0);
  assert.deepEqual(
    s.words.map((w) => [w.word.text, w.status, Math.round(w.progress * 100) / 100, w.line]),
    [
      ["one", "spoken", 1, 0],
      ["two", "current", 0.5, 0],
      ["three.", "upcoming", 0, 0],
    ],
  );
  assert.equal(s.current, 1);
});

test("between two words of a block there is no current word", () => {
  const s = karaokeAt(caps, 0.45)!;
  assert.equal(s.current, -1);
  assert.deepEqual(s.words.map((w) => w.status), ["spoken", "upcoming", "upcoming"]);
  const after = karaokeAt(caps, 1.6)!;
  assert.deepEqual(after.words.map((w) => w.status), ["spoken", "spoken", "spoken"], "lingering after the last word");
  assert.equal(karaokeAt(caps, 2.5), null);
});

test("line numbers are reported for multi-line blocks", () => {
  const two = layoutCaptions([W("aaaa", 0, 0.2), W("bbbb", 0.3, 0.5), W("cccc", 0.6, 0.8)], { maxWidth: 9 });
  const s = karaokeAt(two, 0.7)!;
  assert.deepEqual(s.words.map((w) => w.line), [0, 0, 1]);
  assert.equal(s.current, 2);
});
