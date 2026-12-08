// Rebuild the golden subtitle files from test/golden/input.json. Run `npm run golden`, then review the diff:
// the tests compare against these files byte for byte.
import { readFileSync, writeFileSync } from "node:fs";
import { fromWhisper, layoutCaptions, toASS, toSRT, toVTT } from "../src/index.js";

const dir = new URL("../../test/golden/", import.meta.url);
export function golden(): Record<string, string> {
  const words = fromWhisper(JSON.parse(readFileSync(new URL("input.json", dir), "utf8")));
  const caps = layoutCaptions(words, { maxWidth: 24 });
  return { "out.srt": toSRT(caps), "out.vtt": toVTT(caps), "out.ass": toASS(caps, { width: 1280, height: 720 }) };
}

if (process.argv[1]?.endsWith("make-golden.js")) {
  for (const [name, text] of Object.entries(golden())) writeFileSync(new URL(name, dir), text);
  console.log("golden files written");
}
