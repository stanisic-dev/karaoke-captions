import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasMeasure, DEFAULT_COLORS, drawKaraoke, fontString, layoutCaptions, type CanvasLike, type Word } from "../src/index.js";

const W = (text: string, start: number, end: number): Word => ({ text, start, end });

/** A canvas that records what was drawn. Text is 0.5 × font size wide per character. */
class FakeCtx implements CanvasLike {
  font = "10px sans-serif";
  fillStyle: unknown = "#000";
  textAlign = "start";
  textBaseline = "alphabetic";
  calls: string[] = [];
  texts: { text: string; x: number; y: number; fill: unknown; clipped: boolean }[] = [];
  private depth = 0;
  private clipDepth = -1;
  size() {
    return Number(/([\d.]+)px/.exec(this.font)![1]);
  }
  measureText(text: string) {
    return { width: [...text].length * this.size() * 0.5 };
  }
  fillText(text: string, x: number, y: number) {
    this.texts.push({ text, x, y, fill: this.fillStyle, clipped: this.clipDepth >= 0 && this.depth >= this.clipDepth });
  }
  save() {
    this.depth++;
  }
  restore() {
    if (this.depth === this.clipDepth) this.clipDepth = -1;
    this.depth--;
  }
  beginPath() {
    this.calls.push("beginPath");
  }
  moveTo(x: number, y: number) {
    this.calls.push(`moveTo ${x} ${y}`);
  }
  arcTo() {
    this.calls.push("arcTo");
  }
  closePath() {
    this.calls.push("closePath");
  }
  fill() {
    this.calls.push(`fill ${String(this.fillStyle)}`);
  }
  rect(x: number, y: number, w: number, h: number) {
    this.calls.push(`rect ${x} ${y} ${w} ${h}`);
  }
  clip() {
    this.clipDepth = this.depth;
    this.calls.push("clip");
  }
}

const caps = layoutCaptions([W("one", 0, 1), W("two", 1, 2), W("three", 2, 3)], { maxWidth: 99 });

test("nothing is drawn when no caption is on screen", () => {
  const ctx = new FakeCtx();
  assert.equal(drawKaraoke(ctx, caps, 10, { width: 1000, height: 500 }), null);
  assert.equal(ctx.texts.length, 0);
});

test("three colours, and the line is centred as one group", () => {
  const ctx = new FakeCtx();
  const r = drawKaraoke(ctx, caps, 1.5, { width: 1000, height: 500, fontSize: 20 })!;
  assert.deepEqual(
    ctx.texts.map((t) => [t.text, t.fill]),
    [
      ["one", DEFAULT_COLORS.spoken],
      ["two", DEFAULT_COLORS.current],
      ["three", DEFAULT_COLORS.upcoming],
    ],
  );
  // widths: 30 + 10 + 30 + 10 + 50 = 130, centred in 1000
  assert.deepEqual(r.words.map((w) => w.x), [435, 475, 515]);
  assert.equal(r.words[0]!.x - (1000 - (r.words[2]!.x + r.words[2]!.width)), 0, "equal space left and right");
  assert.equal(r.font, "700 20px system-ui, sans-serif");
  assert.equal(r.scale, 1);
  assert.equal(ctx.textAlign, "left");
  assert.equal(ctx.textBaseline, "middle");
  // bottom position: 5 % margin, one line of 25 px
  assert.equal(r.box.y, 500 * 0.95 - 25);
  assert.equal(r.words[0]!.y, 500 * 0.95 - 12.5);
});

test("the default font size is 6.5 % of the height, and custom colours and fonts are used", () => {
  const ctx = new FakeCtx();
  const r = drawKaraoke(ctx, caps, 0.5, {
    width: 1920,
    height: 1000,
    colors: { current: "#f00" },
    fontFamily: "Inter",
    fontWeight: 500,
  })!;
  assert.equal(r.fontSize, 65);
  assert.equal(r.font, "500 65px Inter");
  assert.equal(ctx.texts[0]!.fill, "#f00");
  assert.equal(ctx.texts[1]!.fill, DEFAULT_COLORS.upcoming);
});

test("pill background behind the whole block, with padding and rounded corners", () => {
  const ctx = new FakeCtx();
  const r = drawKaraoke(ctx, caps, 0.5, { width: 1000, height: 500, fontSize: 20, pill: true })!;
  assert.deepEqual(r.box, { x: 435 - 9, y: 475 - 25 - 5 - 5, w: 130 + 18, h: 25 + 10 });
  assert.equal(ctx.calls.filter((c) => c === "arcTo").length, 4);
  assert.ok(ctx.calls.includes("fill rgba(0, 0, 0, 0.55)"));
  assert.equal(ctx.calls.indexOf(`moveTo ${r.box.x + 10} ${r.box.y}`) >= 0, true, "radius 0.5 × font size");
  const ctx2 = new FakeCtx();
  drawKaraoke(ctx2, caps, 0.5, { width: 1000, height: 500, fontSize: 20, pill: { color: "#123", padX: 0, padY: 0, radius: 99 } });
  assert.ok(ctx2.calls.includes("fill #123"));
});

test("a block too wide for the safe area is scaled down to fit, and stays centred", () => {
  const long = layoutCaptions([W("abcdefghijklmnopqrst", 0, 1)]);
  const ctx = new FakeCtx();
  const r = drawKaraoke(ctx, long, 0.5, { width: 200, height: 200, fontSize: 20, safeMargin: 0.1 })!;
  // 20 chars × 10 px = 200 px, available 160 px
  assert.ok(Math.abs(r.scale - 0.8) < 1e-9);
  assert.ok(Math.abs(r.fontSize - 16) < 1e-9);
  assert.ok(Math.abs(r.words[0]!.x - 20) < 1e-9);
  assert.ok(Math.abs(r.words[0]!.width - 160) < 1e-9);
});

test("multi-line blocks: each line centred on its own; top and center positions", () => {
  const two = layoutCaptions([W("aaaa", 0, 0.2), W("bb", 0.3, 0.5), W("cccccc", 0.6, 0.8)], { maxWidth: 7 });
  assert.equal(two[0]!.lines.length, 2);
  const ctx = new FakeCtx();
  const r = drawKaraoke(ctx, two, 0.1, { width: 400, height: 300, fontSize: 20, position: "top" })!;
  // line 1 "aaaa bb" = 70 px, line 2 "cccccc" = 60 px
  assert.deepEqual(r.words.map((w) => [w.text, w.x, w.y]), [
    ["aaaa", 165, 15 + 12.5],
    ["bb", 215, 15 + 12.5],
    ["cccccc", 170, 15 + 37.5],
  ]);
  const c = drawKaraoke(new FakeCtx(), two, 0.1, { width: 400, height: 300, fontSize: 20, position: "center", lineHeight: 1 })!;
  assert.equal(c.box.y, (300 - 40) / 2);
});

test("sweep: the current word is drawn dim, then gold clipped to its progress", () => {
  const ctx = new FakeCtx();
  drawKaraoke(ctx, caps, 1.25, { width: 1000, height: 500, fontSize: 20, sweep: true });
  const two = ctx.texts.filter((t) => t.text === "two");
  assert.deepEqual(two.map((t) => [t.fill, t.clipped]), [
    [DEFAULT_COLORS.upcoming, false],
    [DEFAULT_COLORS.current, true],
  ]);
  assert.ok(ctx.calls.includes(`rect 475 ${475 - 25} 7.5 25`), ctx.calls.join("|"));
  assert.equal(ctx.texts.filter((t) => t.clipped).length, 1, "the clip ends with the word");
});

test("canvasMeasure and fontString", () => {
  const ctx = new FakeCtx();
  const m = canvasMeasure(ctx, fontString(40));
  assert.equal(m("abcd"), 80);
  assert.equal(ctx.font, "700 40px system-ui, sans-serif");
  assert.equal(fontString(12.3456, { fontFamily: "X", fontWeight: "bold" }), "bold 12.35px X");
  // the measure plugs straight into the layout
  const caps2 = layoutCaptions([W("aa", 0, 1), W("bb", 1, 2)], { measure: m, maxWidth: 90 });
  assert.equal(caps2[0]!.lines.length, 2);
});
