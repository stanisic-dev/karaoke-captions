export * from "./normalize.js";
export * from "./layout.js";
export * from "./karaoke.js";
export * from "./export.js";
export * from "./render.js";
export * from "./synth.js";
import { fromAny } from "./normalize.js";
import { layoutCaptions } from "./layout.js";
/** Detect the input format, normalise the words and lay them out in one call. */
export function captionsFrom(input, opts = {}) {
    return layoutCaptions(fromAny(input, opts), opts);
}
