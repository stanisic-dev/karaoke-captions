// Draw the caption on screen at time t onto a 2D canvas: each line centred as one group (measured with the real
// font), spoken words in one colour, the current word in the highlight colour, upcoming words dimmed.
import { karaokeAt } from "./karaoke.js";
export const DEFAULT_COLORS = {
    spoken: "#ffffff",
    current: "#ffc857",
    upcoming: "rgba(255, 255, 255, 0.45)",
};
/** A `measure` for layoutCaptions that uses the canvas with the font you will draw with. */
export function canvasMeasure(ctx, font) {
    return (text) => {
        ctx.font = font;
        return ctx.measureText(text).width;
    };
}
export function fontString(size, opts = {}) {
    return `${opts.fontWeight ?? 700} ${Math.round(size * 100) / 100}px ${opts.fontFamily ?? "system-ui, sans-serif"}`;
}
function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}
export function drawKaraoke(ctx, captions, t, opts) {
    const state = karaokeAt(captions, t);
    if (!state)
        return null;
    const W = opts.width;
    const H = opts.height;
    const colors = { ...DEFAULT_COLORS, ...opts.colors };
    const margin = opts.safeMargin ?? 0.05;
    const lineHeight = opts.lineHeight ?? 1.25;
    const pill = opts.pill ? (opts.pill === true ? {} : opts.pill) : null;
    const padXu = pill ? pill.padX ?? 0.45 : 0;
    const padYu = pill ? pill.padY ?? 0.25 : 0;
    const lines = state.caption.lines;
    const measureAt = (size) => {
        ctx.font = fontString(size, opts);
        const space = ctx.measureText(" ").width;
        const widths = lines.map((l) => l.words.map((w) => ctx.measureText(w.text).width));
        const lineW = widths.map((ws) => ws.reduce((s, x) => s + x, 0) + space * Math.max(0, ws.length - 1));
        return { space, widths, lineW, maxW: Math.max(...lineW) };
    };
    let size = opts.fontSize ?? H * 0.065;
    let m = measureAt(size);
    const avail = W * (1 - 2 * margin);
    let scale = 1;
    const need = m.maxW + 2 * padXu * size;
    if (need > avail) {
        scale = avail / need;
        size *= scale;
        m = measureAt(size);
    }
    const font = fontString(size, opts);
    const lineH = size * lineHeight;
    const blockH = lineH * lines.length;
    const padX = padXu * size;
    const padY = padYu * size;
    const pos = opts.position ?? "bottom";
    const top = pos === "bottom" ? H * (1 - margin) - blockH - padY : pos === "top" ? H * margin + padY : (H - blockH) / 2;
    const box = { x: (W - m.maxW) / 2 - padX, y: top - padY, w: m.maxW + 2 * padX, h: blockH + 2 * padY };
    ctx.save();
    if (pill) {
        ctx.fillStyle = pill.color ?? "rgba(0, 0, 0, 0.55)";
        roundRect(ctx, box.x, box.y, box.w, box.h, (pill.radius ?? 0.5) * size);
        ctx.fill();
    }
    ctx.font = font;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const out = [];
    let k = 0;
    lines.forEach((l, li) => {
        let x = (W - m.lineW[li]) / 2;
        const y = top + li * lineH + lineH / 2;
        l.words.forEach((w, wi) => {
            const ws = state.words[k++];
            const width = m.widths[li][wi];
            if (ws.status === "current" && opts.sweep) {
                ctx.fillStyle = colors.upcoming;
                ctx.fillText(w.text, x, y);
                ctx.save();
                ctx.beginPath();
                ctx.rect(x, y - lineH / 2, width * ws.progress, lineH);
                ctx.clip();
                ctx.fillStyle = colors.current;
                ctx.fillText(w.text, x, y);
                ctx.restore();
            }
            else {
                ctx.fillStyle = colors[ws.status];
                ctx.fillText(w.text, x, y);
            }
            out.push({ text: w.text, x, y, width, status: ws.status });
            x += width + m.space;
        });
    });
    ctx.restore();
    return { font, fontSize: size, scale, box, words: out };
}
