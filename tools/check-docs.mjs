// CI guard: the demo in docs/ runs exactly the code `npm run build` produces, its sample inputs are what
// tools/make-samples.ts writes, and everything the page imports exists.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
let bad = 0;
const fail = (msg) => { console.error(msg); bad++; };
for (const f of readdirSync("dist").filter((f) => f.endsWith(".js"))) {
  if (!existsSync(`docs/lib/${f}`) || readFileSync(`dist/${f}`, "utf8") !== readFileSync(`docs/lib/${f}`, "utf8")) fail(`docs/lib/${f} is out of date, run npm run demo`);
}
const { samples } = await import("../dist-test/tools/make-samples.js");
for (const [name, text] of Object.entries(samples())) {
  const path = `docs/samples/${name}`;
  if (!existsSync(path) || readFileSync(path, "utf8") !== text) fail(`${path} is out of date, run npm run samples`);
  else if (statSync(path).size > 200 * 1024) fail(`${path} is over 200 kB`);
}
const lib = await import("../dist/index.js");
const app = readFileSync("docs/app.js", "utf8");
const imported = /import \{([^}]+)\} from "\.\/lib\/index\.js"/.exec(app);
if (!imported) fail("docs/app.js does not import ./lib/index.js");
else for (const name of imported[1].split(",").map((s) => s.trim())) if (!(name in lib)) fail(`docs/app.js imports a missing export: ${name}`);
for (const m of app.matchAll(/file: "(samples\/[^"]+)"/g)) if (!existsSync(`docs/${m[1]}`)) fail(`docs/app.js loads a missing file: ${m[1]}`);
const html = readFileSync("docs/index.html", "utf8");
if (!html.includes('src="app.js"')) fail("docs/index.html does not load app.js");
if (/\b(alert|confirm|prompt)\(/.test(app + html)) fail("native dialogs are not allowed in the demo");
if (bad) process.exit(1);
console.log("docs ok");
