import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  assColor,
  assHeader,
  assInlineColor,
  assKaraokeText,
  assTime,
  layoutCaptions,
  parseHex,
  srtTime,
  toASS,
  toSRT,
  toVTT,
  vttTime,
  type Caption,
  type Word,
} from "../src/index.js";
import { golden } from "../tools/make-golden.js";

const W = (text: string, start: number, end: number): Word => ({ text, start, end });
const read = (name: string) => readFileSync(new URL(`../../test/golden/${name}`, import.meta.url), "utf8");

test("time formats", () => {
  assert.equal(srtTime(0), "00:00:00,000");
  assert.equal(srtTime(3725.5), "01:02:05,500");
  assert.equal(srtTime(59.9996), "00:01:00,000", "rounds to the millisecond, carrying into the minute");
  assert.equal(srtTime(-2), "00:00:00,000");
  assert.equal(srtTime(360000), "100:00:00,000", "more than 99 hours keeps all digits");
  assert.equal(vttTime(1.2345), "00:00:01.235");
  assert.equal(assTime(3725.5), "1:02:05.50");
  assert.equal(assTime(0.004), "0:00:00.00");
  assert.equal(assTime(0.005), "0:00:00.01");
  assert.equal(assTime(12.349), "0:00:12.35");
});

const caps = layoutCaptions([W("Hello", 0.5, 0.9), W("there.", 1, 1.6), W("<Bye>", 3, 3.4), W("&", 3.5, 3.6), W("now", 3.6, 4)]);

test("SRT, exact", () => {
  assert.equal(
    toSRT(caps),
    "1\n00:00:00,500 --> 00:00:02,200\nHello there.\n\n2\n00:00:03,000 --> 00:00:04,600\n<Bye> & now\n",
  );
  assert.equal(toSRT([]), "");
});

test("WebVTT with inline word timestamps, exact; plain mode without them", () => {
  assert.equal(
    toVTT(caps),
    "WEBVTT\n\n00:00:00.500 --> 00:00:02.200\n<c>Hello</c> <00:00:01.000><c>there.</c>\n\n" +
      "00:00:03.000 --> 00:00:04.600\n<c>&lt;Bye&gt;</c> <00:00:03.500><c>&amp;</c> <00:00:03.600><c>now</c>\n",
  );
  assert.equal(
    toVTT(caps, { karaoke: false }),
    "WEBVTT\n\n00:00:00.500 --> 00:00:02.200\nHello there.\n\n00:00:03.000 --> 00:00:04.600\n&lt;Bye&gt; &amp; now\n",
  );
  assert.equal(toVTT([]), "WEBVTT\n\n");
});

test("a cue is at least 1 ms long, and a word timestamp is only written strictly inside its cue", () => {
  const c: Caption = {
    index: 0,
    start: 2,
    end: 2,
    text: "a b",
    words: [],
    lines: [{ text: "a b", start: 2, end: 2, width: 3, words: [{ ...W("a", 2, 2), index: 0 }, { ...W("b", 2.0004, 2.0004), index: 1 }] }],
  };
  assert.equal(toSRT([c]), "1\n00:00:02,000 --> 00:00:02,001\na b\n");
  assert.equal(toVTT([c]), "WEBVTT\n\n00:00:02.000 --> 00:00:02.001\n<c>a</c> <c>b</c>\n");
  assert.match(toASS([c]), /Dialogue: 0,0:00:02\.00,0:00:02\.01,/);
});

test("colours", () => {
  assert.deepEqual(parseHex("#ffc857"), [255, 200, 87, 255]);
  assert.deepEqual(parseHex("fff"), [255, 255, 255, 255]);
  assert.deepEqual(parseHex("#0008"), [0, 0, 0, 136]);
  assert.deepEqual(parseHex("#11223344"), [17, 34, 51, 68]);
  assert.throws(() => parseHex("#12345"), RangeError);
  assert.throws(() => parseHex("red"), RangeError);
  assert.equal(assColor("#ffc857"), "&H0057C8FF");
  assert.equal(assColor("#ffffff73"), "&H8CFFFFFF");
  assert.equal(assColor("#00000000"), "&HFF000000");
  assert.equal(assInlineColor("#ffc857"), "&H57C8FF&");
});

test("ASS karaoke text: \\k in centiseconds, gaps as empty syllables, colour change at each word end", () => {
  const c = layoutCaptions([W("Hi", 1.0, 1.25), W("you", 1.25, 1.5), W("there", 1.7, 2.0)])[0]!;
  assert.equal(
    assKaraokeText(c),
    "{\\k25\\1c&H57C8FF&\\t(250,251,\\1c&HFFFFFF&)}Hi {\\k25\\1c&H57C8FF&\\t(500,501,\\1c&HFFFFFF&)}you" +
      "{\\k20} {\\k30\\1c&H57C8FF&\\t(1000,1001,\\1c&HFFFFFF&)}there",
  );
  assert.equal(assKaraokeText(c, { mode: "k" }), "{\\k25}Hi {\\k25}you{\\k20} {\\k30}there");
  assert.equal(assKaraokeText(c, { mode: "kf" }), "{\\kf25}Hi {\\kf25}you{\\kf20} {\\kf30}there");
  assert.equal(
    assKaraokeText(c, { colors: { current: "#ff0000", spoken: "#00ff00" } }).split("}")[0],
    "{\\k25\\1c&H0000FF&\\t(250,251,\\1c&H00FF00&)",
  );
});

test("ASS: rounding happens once per boundary, so \\k sums never drift from the real end", () => {
  const words = Array.from({ length: 30 }, (_, i) => W(`w${i}`, 0.333 * i, 0.333 * i + 0.333));
  const c = layoutCaptions(words, { maxWidth: 1000, maxLineDuration: 99, maxBlockDuration: 99, linePause: 99 })[0]!;
  const sum = [...assKaraokeText(c, { mode: "k" }).matchAll(/\\k(\d+)/g)].reduce((s, m) => s + Number(m[1]), 0);
  assert.equal(sum, Math.round(words[29]!.end * 100) - Math.round(words[0]!.start * 100));
});

test("ASS: a lead-in before the first word, line breaks as \\N, and braces / backslashes kept out of the tags", () => {
  const c: Caption = {
    index: 0,
    start: 0,
    end: 2,
    text: "",
    words: [],
    lines: [
      { text: "", start: 0, end: 0, width: 0, words: [{ ...W("{x}", 0.5, 0.8), index: 0 }] },
      { text: "", start: 0, end: 0, width: 0, words: [{ ...W("a\\Nb", 1, 1.5), index: 1 }] },
    ],
  };
  assert.equal(assKaraokeText(c, { mode: "k" }), "{\\k50}{\\k30}(x){\\k20}\\N{\\k50}a⧵Nb");
});

test("ASS header: styles, play resolution, box mode", () => {
  const h = assHeader();
  assert.match(h, /^\[Script Info\]\n/);
  assert.match(h, /\nScriptType: v4\.00\+\n/);
  assert.match(h, /\nPlayResX: 1920\nPlayResY: 1080\n/);
  assert.match(h, /\nStyle: Karaoke,Arial,70,&H00FFFFFF,&H8CFFFFFF,&H00000000,&H66000000,-1,0,0,0,100,100,0,0,1,3,0,2,96,96,76,1\n/);
  assert.match(h, /\n\[Events\]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text$/);
  const box = assHeader({ box: true, bold: false, fontName: "Inter", fontSize: 40, styleName: "Cap", title: "T", marginV: 10, marginH: 20 });
  assert.match(box, /\nTitle: T\n/);
  assert.match(box, /\nStyle: Cap,Inter,40,&H00FFFFFF,&H8CFFFFFF,&H00000000,&H66000000,0,0,0,0,100,100,0,0,3,12,0,2,20,20,10,1\n/);
  assert.match(toASS(caps, { styleName: "Cap" }), /\nDialogue: 0,0:00:00\.50,0:00:02\.20,Cap,,0,0,0,,/);
});

test("golden files: SRT, WebVTT and ASS for a tricky input match byte for byte", () => {
  const g = golden();
  for (const name of ["out.srt", "out.vtt", "out.ass"]) assert.equal(g[name], read(name), name);
});
