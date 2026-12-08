// Write the demo's sample inputs: fully synthetic word timings in the ElevenLabs and Whisper formats.
// No audio, no voice: the timings come from a words-per-second model with a fixed seed.
import { writeFileSync } from "node:fs";
import { synthesizeWords, toElevenLabsAlignment, toWhisperJson } from "../src/index.js";

const PROMO =
  "Every video we ship gets captions, word by word. The hard part was never drawing them. " +
  "It was breaking lines in the right place, keeping time with the voice, and exporting files an editor can open. " +
  "So the current word glows gold, the spoken ones stay white, and the rest wait their turn.";

const EXPLAINER =
  "Here is how it works. First, word timestamps come in, from a voice engine or from speech recognition. " +
  "They are cleaned: punctuation sticks to its word, overlaps are cut, and tiny words get a minimum length. " +
  "Then lines are balanced, pauses start new blocks, and every block exports to SRT, WebVTT, or ASS — même en français, ¿y en español?";

const stringify = (x: unknown) => JSON.stringify(x) + "\n";

export function samples(): Record<string, string> {
  const promo = synthesizeWords(PROMO, { seed: 11, wordsPerSecond: 2.7 });
  const explainer = synthesizeWords(EXPLAINER, { seed: 23, wordsPerSecond: 2.9 });
  return {
    "promo.elevenlabs.json": stringify({ alignment: toElevenLabsAlignment(promo) }),
    "explainer.whisper.json": stringify(toWhisperJson(explainer, { splitPunctuation: true })),
  };
}

if (process.argv[1]?.endsWith("make-samples.js")) {
  for (const [name, text] of Object.entries(samples())) writeFileSync(new URL(`../../docs/samples/${name}`, import.meta.url), text);
  console.log("samples written");
}
