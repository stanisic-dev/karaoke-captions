export * from "./normalize.js";
export * from "./layout.js";
export * from "./karaoke.js";
export * from "./export.js";
export * from "./render.js";
export * from "./synth.js";

import { fromAny, type NormalizeOptions } from "./normalize.js";
import { layoutCaptions, type Caption, type LayoutOptions } from "./layout.js";

/** Detect the input format, normalise the words and lay them out in one call. */
export function captionsFrom(input: unknown, opts: LayoutOptions & NormalizeOptions = {}): Caption[] {
  return layoutCaptions(fromAny(input, opts), opts);
}
