<!-- karaoke-captions · README styled per stanisic-dev README-STYLE.md -->
<p align="center">
  <a href="https://stanisic-dev.github.io/karaoke-captions/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.png">
      <source media="(prefers-color-scheme: light)" srcset="docs/media/banner-light.png">
      <img alt="karaoke-captions — Word-by-word captions: SRT, VTT, ASS" src="docs/media/banner-dark.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/stanisic-dev/karaoke-captions/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/stanisic-dev/karaoke-captions/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/karaoke-captions/commits/main"><img alt="Version" src="https://img.shields.io/badge/version-0.1.0-ff8a3d?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/karaoke-captions"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="https://stanisic-dev.github.io/karaoke-captions/"><img alt="Live demo" src="https://img.shields.io/badge/demo-live-ff5a1f?style=flat-square&logo=googlechrome&logoColor=white"></a>
</p>

# karaoke-captions

**Word-by-word captions: SRT, VTT, ASS**

Word-by-word karaoke captions from word timestamps. You give it the timings a voice engine or a speech recogniser
returns (ElevenLabs character alignment or Whisper word JSON), and it gives you caption blocks with balanced lines,
the karaoke state of every word at any moment, SRT, WebVTT and ASS files, and a canvas renderer that draws the
current word in gold, spoken words in white and upcoming words dimmed. TypeScript, zero runtime dependencies.

<p align="center">
  <a href="https://stanisic-dev.github.io/karaoke-captions/"><img alt="Open the live demo" src="https://img.shields.io/badge/%E2%96%B6%20%20Live%20demo-stanisic--dev.github.io%2Fkaraoke--captions-ff5a1f?style=for-the-badge"></a>
</p>

A generated 16:9 "video" with captions lighting up
word by word, play/pause and scrubbing, and the SRT / WebVTT / ASS export next to it with copy and download.

![demo](docs/demo.png)

## Background

Opus Video is how I make promo and explainer videos for Vendreel and Formion: the whole film is code, rendered
frame by frame in a headless browser, and every video gets word-by-word captions synced to the narration. Drawing a
gold word is the easy part. The parts that took the time were everything around it:

- the timestamps arrive in different shapes (characters from a TTS engine, words from speech recognition), with
  overlaps, zero-length words and punctuation as separate tokens;
- lines have to break where a reader expects, not just where the width runs out, and a block should not end with
  one orphaned word;
- editors want files, and in ASS the karaoke timing has to be exact to the centisecond or it drifts over a long line.

This repository is that part, pulled out of the video pipeline so it can be tested on its own and reused anywhere a
caption track is needed.

## How it works

```text
 ElevenLabs alignment ─┐                       ┌─► karaokeAt(t)  spoken / current (0–1) / upcoming
 (chars + times)       ├─► normalize ─► layout ┼─► drawKaraoke(ctx, t)  canvas
 Whisper JSON ─────────┘   {text,      blocks  ├─► toSRT
 (segments[].words[])       start,     of 1–N  ├─► toVTT   <00:00:01.200><c>word</c>
                            end}[]     lines   └─► toASS   {\k25}word  (+ colour change per word)
```

**Normalise.** ElevenLabs characters are grouped into words at whitespace. Whisper tokens are trimmed, and in
openai-whisper / faster-whisper output a token without a leading space is glued to the previous one (subword pieces).
Then every list gets the same cleaning: NFC, swapped or non-finite times fixed or dropped, closing punctuation
(`,` `.` `?` `”`) glued to the word before, opening marks (`¿` `“` `(`) to the word after, symbols like `&` and `—` kept
as words. Overlaps are cut at the later word's start, and zero-length words get a minimum length that never runs into
the next word.

**Layout.** A block grows word by word while it still fits in `maxLines` lines. It ends earlier at a long pause, at
the end of a sentence, or when it gets too long in time. When a block is full, the break moves back to a clause
(`,` `;` `:`) in its second half if there is one, and a short tail like "open." pulls a few words over from the
block before. Inside a block the lines are chosen by a small dynamic program: every line fits the width and the time
limit, a short pause always ends a line, and the sum of squared unused width is minimised, so two lines come out
balanced instead of one full and one nearly empty. Width comes from a pluggable `measure`; the default counts
graphemes, the canvas renderer gives you one that uses the real font.

**Karaoke state.** `karaokeAt(captions, t)` finds the block on screen by binary search and returns every word with
its status and progress. A block lingers a little after its last word, never into the next block.

**ASS.** `\k` durations are computed from rounded boundaries (centiseconds from the event start), not from rounded
durations, so they add up exactly to the line. Silence becomes an empty syllable. Plain `\k` only has two colours
(secondary before, primary after), so the default mode also sets the current colour on each word and switches it to
the spoken colour at the word's end with `\t`, which gives the same three colours as the canvas.

## Quick start

```bash
npm install
npm test            # 57 tests, node:test
npm run coverage    # 100 % of lines in src/
npm run golden      # rebuild test/golden/* from test/golden/input.json (review the diff)
npm run samples     # rebuild the demo's synthetic sample inputs
```

```ts
import { captionsFrom, karaokeAt, toASS, toSRT, toVTT, drawKaraoke, canvasMeasure, fontString } from "karaoke-captions";

const json = await (await fetch("timings.json")).json();   // ElevenLabs or Whisper, detected
const ctx = canvas.getContext("2d")!;
const caps = captionsFrom(json, {
  measure: canvasMeasure(ctx, fontString(64)),   // break lines with the real font
  maxWidth: canvas.width * 0.72,
  maxLines: 2,
});

writeFile("captions.srt", toSRT(caps));
writeFile("captions.vtt", toVTT(caps));
writeFile("captions.ass", toASS(caps, { width: 1920, height: 1080, fontName: "Inter" }));

// in the render loop
drawKaraoke(ctx, caps, video.currentTime, { width: canvas.width, height: canvas.height, fontSize: 64, pill: true });
// or drive your own drawing
const s = karaokeAt(caps, t);   // { caption, words: [{ word, line, status, progress }], current }
```

The pieces are also exported one by one: `fromElevenLabs`, `fromWhisper`, `normalizeWords`, `layoutCaptions`,
`captionAt`, `wordProgress`, `assKaraokeText`, `assHeader`, and `synthesizeWords` / `toElevenLabsAlignment` /
`toWhisperJson` for generating test timings without audio.

## Tests

Timing math, both input formats (including the round trip synthetic words → format → words), punctuation and overlap
rules, every line-breaking rule, the karaoke state at the edges (zero-length words, gaps, block ends), exact SRT /
WebVTT / ASS strings, and the renderer on a fake canvas that records what was drawn and where. `test/golden/` holds a
tricky input (Spanish and French, `¿…?`, `&`, `—`, `<tags>`, `{braces}`, a timestamp past one hour) and the three
files it must produce byte for byte.

## Architecture

```mermaid
flowchart LR
  EL["ElevenLabs alignment"] --> N["normalize.ts"]
  WH["Whisper JSON"] --> N
  N --> LY["layout.ts<br/>blocks + balanced lines"]
  LY --> K["karaoke.ts<br/>state at time t"]
  LY --> EX["export.ts<br/>SRT · VTT · ASS"]
  K --> RE["render.ts<br/>canvas"]
```


## Tech stack

- TypeScript 5 (strict), no runtime dependencies
- Canvas 2D renderer with real font measuring
- `node:test` with golden files
- GitHub Actions, GitHub Pages demo


## Project structure

```text
package.json
src/export.ts
src/index.ts
src/karaoke.ts
src/layout.ts
src/normalize.ts
src/render.ts
src/synth.ts
test/export.test.ts
test/karaoke.test.ts
test/layout.test.ts
test/normalize.test.ts
test/render.test.ts
test/synth.test.ts
tools/check-docs.mjs
tools/make-golden.ts
tools/make-samples.ts
docs/            the browser demo, served by GitHub Pages
```

## Limits

- Line breaking is a heuristic for languages that separate words with spaces. Chinese or Japanese without spaces
  need a tokenizer first; each token then counts as a word.
- "Sentence end" is a full stop, `!`, `?` or `…` at the end of a word, so an abbreviation like "Dr." also ends a
  block. Turn it into a line break with `sentenceBreak: "line"` if that matters.
- The default `measure` counts characters. For real pixel widths pass a canvas measure with the same font you draw
  with, otherwise lines can come out wider than you planned (the renderer then shrinks the block to fit).
- WebVTT players differ in how they style `<c>` and inline timestamps; many show them as plain text. The `\k` karaoke
  in ASS is the format editors and libass actually animate.
- The demo's timings are synthetic. Real speech has uneven pauses, which mostly makes the layout look better, not
  worse.

## Contributing

Issues and pull requests are welcome. Please keep changes small and run the tests before opening a PR; a bug report with a failing input is the most useful thing you can send me.

## License

MIT

---

<p align="center">
  <a href="https://github.com/stanisic-dev"><img alt="stanisic-dev" src="docs/media/banner-mark.svg" width="28" height="28"></a><br>
  <sub>Part of the <a href="https://github.com/stanisic-dev"><b>stanisic-dev</b></a> portfolio · built by Stanišić in Belgrade · <a href="mailto:stanisic.dev@gmail.com">stanisic.dev@gmail.com</a></sub>
</p>
