import { captionsFrom, canvasMeasure, drawKaraoke, fontString, karaokeAt, toASS, toSRT, toVTT } from "./lib/index.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const hash = (key) => (location.hash.match(new RegExp(`${key}=([^&]+)`)) || [])[1];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
root.dataset.theme = hash("theme") || localStorage.getItem("kc-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

const SAMPLES = {
  promo: { file: "samples/promo.elevenlabs.json", format: "ElevenLabs alignment (characters + times)", name: "promo" },
  explainer: { file: "samples/explainer.whisper.json", format: "Whisper JSON (segments[].words[])", name: "explainer" },
};
const W = 1280;
const H = 720;
const FONT_SIZE = H * 0.065;
const film = $("film");
const fctx = film.getContext("2d");
const tl = $("timeline");
const tctx = tl.getContext("2d");

const state = { sample: "promo", fmt: "srt", caps: [], words: 0, duration: 1, t: 0, playing: false, last: 0, pill: true, sweep: false, cache: {}, exports: {} };

const fmtClock = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

// ---------- background: a quiet, generated "video" behind the captions ----------
function background(ctx, t) {
  const hue = 225 + 25 * Math.sin(t * 0.12);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, `hsl(${hue}, 55%, 14%)`);
  g.addColorStop(0.55, `hsl(${hue + 35}, 45%, 18%)`);
  g.addColorStop(1, `hsl(${hue + 70}, 50%, 12%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // drifting soft discs
  for (let i = 0; i < 7; i++) {
    const a = t * (0.05 + i * 0.012) + i * 1.7;
    const x = W * (0.5 + 0.42 * Math.sin(a + i));
    const y = H * (0.42 + 0.3 * Math.cos(a * 0.8 + i * 2.1));
    const r = 90 + 60 * ((i * 37) % 5);
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `hsla(${hue + i * 28}, 80%, 62%, 0.22)`);
    rg.addColorStop(1, `hsla(${hue + i * 28}, 80%, 62%, 0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // perspective grid floor
  ctx.save();
  ctx.strokeStyle = "rgba(160, 190, 255, 0.10)";
  ctx.lineWidth = 1;
  const horizon = H * 0.56;
  for (let i = -12; i <= 12; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * 22, horizon);
    ctx.lineTo(W / 2 + i * 160, H);
    ctx.stroke();
  }
  const shift = (t * 0.25) % 1;
  for (let k = 0; k < 9; k++) {
    const z = (k + shift) / 9;
    const y = horizon + (H - horizon) * z * z;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();
  // corner label, like a lower third
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  // keep the label readable when the 1280 px film is shown phone-sized (at least ~10 css px)
  const shown = ctx.canvas.clientWidth || W;
  const label = Math.min(44, Math.max(18, Math.round((10 * W) / shown)));
  ctx.font = fontString(label, { fontWeight: 600 });
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(`SAMPLE · ${SAMPLES[state.sample].name.toUpperCase()}`, 36, 32);
}

// ---------- timeline under the film ----------
const css = (name) => getComputedStyle(root).getPropertyValue(name).trim();
function sizeTimeline() {
  const r = tl.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  tl.width = Math.max(1, Math.round(r.width * dpr));
  tl.height = Math.max(1, Math.round(r.height * dpr));
  tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function drawTimeline() {
  const w = tl.width / (window.devicePixelRatio || 1);
  const h = tl.height / (window.devicePixelRatio || 1);
  const x = (t) => (t / state.duration) * w;
  tctx.clearRect(0, 0, w, h);
  state.caps.forEach((c, i) => {
    tctx.fillStyle = i % 2 ? css("--track") : css("--line");
    tctx.globalAlpha = 0.9;
    tctx.fillRect(x(c.start), 6, Math.max(1, x(c.end) - x(c.start)), h - 12);
    tctx.globalAlpha = 1;
    for (const word of c.words) {
      tctx.fillStyle = state.t >= word.end ? css("--fg") : state.t >= word.start ? "#ffc857" : css("--muted");
      tctx.fillRect(x(word.start), h / 2 - 5, Math.max(1.5, x(word.end) - x(word.start) - 1), 10);
    }
  });
  tctx.fillStyle = css("--accent");
  tctx.fillRect(Math.round(x(state.t)) - 1, 0, 2, h);
}

// ---------- frame ----------
function render() {
  background(fctx, state.t);
  drawKaraoke(fctx, state.caps, state.t, {
    width: W,
    height: H,
    fontSize: FONT_SIZE,
    pill: state.pill ? { color: "rgba(5, 8, 20, 0.62)" } : false,
    sweep: state.sweep,
    safeMargin: 0.06,
  });
  drawTimeline();
  $("clock").value = `${fmtClock(state.t)} / ${fmtClock(state.duration)}`;
  panel();
}

let lastPanel = "";
function panel() {
  const s = karaokeAt(state.caps, state.t);
  const cur = s && s.current >= 0 ? s.words[s.current] : null;
  const key = `${state.sample}|${s ? s.caption.index : -1}|${s ? s.words.map((w) => w.status[0]).join("") : ""}|${cur ? Math.round(cur.progress * 10) : ""}`;
  if (key === lastPanel) return;
  lastPanel = key;
  $("blockNo").textContent = s ? `block ${s.caption.index + 1} of ${state.caps.length}` : "between blocks";
  const rows = [
    ["Input", SAMPLES[state.sample].format],
    ["Words / blocks", `${state.words} / ${state.caps.length}`],
    ["Current word", cur ? `${cur.word.text} (${Math.round(cur.progress * 100)} %)` : "–"],
    ["Block time", s ? `${s.caption.start.toFixed(2)} – ${s.caption.end.toFixed(2)} s` : "–"],
  ];
  const dl = $("stats");
  dl.replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    return [dt, dd];
  }));
  const ol = $("now");
  ol.replaceChildren(...(s ? s.words : []).map((w) => {
    const li = document.createElement("li");
    li.className = w.status === "current" ? "cur" : w.status === "spoken" ? "done" : "next";
    li.textContent = `${w.word.text}  ${w.word.start.toFixed(2)}–${w.word.end.toFixed(2)} s`;
    return li;
  }));
}

// ---------- playback ----------
function setPlaying(on) {
  state.playing = on;
  $("play").querySelector("span").textContent = on ? "Pause" : "Play";
  $("play").setAttribute("aria-label", on ? "Pause" : "Play");
  $("playIcon").setAttribute("d", on ? "M4 2.5h3v11H4zm5 0h3v11H9z" : "M4 2.5v11l9-5.5z");
  if (on) {
    if (state.t >= state.duration - 0.01) state.t = 0;
    state.last = performance.now();
    requestAnimationFrame(tick);
  }
}
function tick(now) {
  if (!state.playing) return;
  state.t = Math.min(state.duration, state.t + (now - state.last) / 1000);
  state.last = now;
  render();
  if (state.t >= state.duration) setPlaying(false);
  else requestAnimationFrame(tick);
}
function seek(t) {
  state.t = Math.max(0, Math.min(state.duration, t));
  state.last = performance.now();
  render();
}

// ---------- sample + export ----------
async function load(name) {
  state.sample = name;
  for (const b of document.querySelectorAll("[data-sample]")) b.setAttribute("aria-pressed", String(b.dataset.sample === name));
  if (!state.cache[name]) {
    const res = await fetch(SAMPLES[name].file);
    if (!res.ok) throw new Error(`${SAMPLES[name].file}: HTTP ${res.status}`);
    state.cache[name] = await res.json();
  }
  const measure = canvasMeasure(fctx, fontString(FONT_SIZE));
  state.caps = captionsFrom(state.cache[name], { measure, maxWidth: W * 0.72, maxLines: 2 });
  state.words = state.caps.reduce((n, c) => n + c.words.length, 0);
  state.duration = (state.caps.at(-1)?.end ?? 1) + 0.8;
  state.exports = {
    srt: toSRT(state.caps),
    vtt: toVTT(state.caps),
    ass: toASS(state.caps, { title: `karaoke-captions ${name} sample`, width: 1920, height: 1080 }),
  };
  showExport();
  lastPanel = "";
  seek(0);
}
function showExport() {
  for (const b of document.querySelectorAll("[data-fmt]")) b.setAttribute("aria-pressed", String(b.dataset.fmt === state.fmt));
  $("out").value = state.exports[state.fmt] ?? "";
}
let toastTimer = 0;
function toast(msg, err = false) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.toggle("err", err);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ""; }, 2600);
}

$("play").onclick = () => setPlaying(!state.playing);
$("restart").onclick = () => seek(0);
for (const b of document.querySelectorAll("[data-sample]")) b.onclick = () => load(b.dataset.sample).catch(fail);
for (const b of document.querySelectorAll("[data-fmt]")) b.onclick = () => { state.fmt = b.dataset.fmt; showExport(); };
for (const id of ["pill", "sweep"]) {
  $(id).onclick = () => {
    state[id] = !state[id];
    $(id).setAttribute("aria-pressed", String(state[id]));
    render();
  };
}
$("theme").onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("kc-theme", root.dataset.theme);
  render();
};
$("copy").onclick = async () => {
  const text = $("out").value;
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${state.fmt.toUpperCase()} (${text.length.toLocaleString()} characters)`);
  } catch {
    $("out").select();
    toast("Clipboard blocked by the browser; the text is selected, press Ctrl+C", true);
  }
};
$("download").onclick = () => {
  const ext = state.fmt;
  const type = ext === "vtt" ? "text/vtt" : "text/plain";
  const url = URL.createObjectURL(new Blob([$("out").value], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.sample}.${ext}`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Saved ${state.sample}.${ext}`);
};

// timeline: click, drag, keys
let dragging = false;
const seekAt = (e) => {
  const r = tl.getBoundingClientRect();
  seek(((e.clientX - r.left) / r.width) * state.duration);
};
tl.addEventListener("pointerdown", (e) => { dragging = true; tl.setPointerCapture(e.pointerId); seekAt(e); });
tl.addEventListener("pointermove", (e) => { if (dragging) seekAt(e); });
tl.addEventListener("pointerup", () => { dragging = false; });
tl.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault();
    seek(state.t + (e.key === "ArrowRight" ? 1 : -1));
  } else if (e.key === " ") {
    e.preventDefault();
    setPlaying(!state.playing);
  }
});
addEventListener("resize", () => { sizeTimeline(); render(); });

function fail(err) {
  $("status").textContent = `Could not load the sample: ${err.message}`;
  $("status").classList.add("err");
}

sizeTimeline();
const start = hash("sample") in SAMPLES ? hash("sample") : "promo";
load(start)
  .then(() => {
    $("status").textContent = "Click or drag the timeline to scrub. Toggle the pill and the sweep fill to see the renderer options.";
    const at = Number(hash("t"));
    if (Number.isFinite(at) && at > 0) seek(at);
    else if (!reduced) setPlaying(true);
  })
  .catch(fail);
