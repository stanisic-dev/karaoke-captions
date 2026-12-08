// What is on screen at time t: which caption block, and for every word in it whether it was already spoken,
// is being spoken now (and how far in), or is still to come.
/** Progress through one word at time t, 0–1. A zero-length word jumps from 0 to 1 at its start. */
export function wordProgress(w, t) {
    if (t < w.start)
        return 0;
    if (t >= w.end)
        return 1;
    return (t - w.start) / (w.end - w.start);
}
export function wordStatus(w, t) {
    if (t < w.start)
        return "upcoming";
    if (t >= w.end)
        return "spoken";
    return "current";
}
/** The caption on screen at t (start <= t < end), by binary search. Captions must be sorted, as layoutCaptions returns them. */
export function captionAt(captions, t) {
    let lo = 0;
    let hi = captions.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const c = captions[mid];
        if (t < c.start)
            hi = mid - 1;
        else if (t >= c.end)
            lo = mid + 1;
        else
            return c;
    }
    return null;
}
export function karaokeAt(captions, t) {
    const caption = captionAt(captions, t);
    if (!caption)
        return null;
    const words = [];
    let current = -1;
    caption.lines.forEach((l, line) => {
        for (const word of l.words) {
            const status = wordStatus(word, t);
            if (status === "current")
                current = words.length;
            words.push({ word, line, status, progress: wordProgress(word, t) });
        }
    });
    return { caption, words, current };
}
