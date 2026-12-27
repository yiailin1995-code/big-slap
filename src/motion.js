// What moved in the camera's picture, and where to. A fast hand is a smear in one or two pictures: no hand reader finds it there, but it is still the
// biggest thing that is somewhere it was not a moment ago. Works on small pictures: one of light and dark, and one of warm and cold, since a hand in front
// of a pale wall is often just as light as the wall. No page in here, so it can be tested.
const BOX = [0.15, 0.36]; // a hand with its smear, as a share of the picture's width and height
const FULL = 0.3;         // a box this full of movement is worth looking at
const FINE = 4;           // steps to one shade of grey: in a dark picture everything lies within a few shades
const WIDE = 90;          // shades between the dark and the light parts of a picture in good light; with less, less of a difference is needed
const BOOK = 20;          // so many pictures are remembered
const ALL = 0.6;          // more of the picture than this changing at once is the light, not a hand
const FAINT = 1, MOVED = 2; // the two levels of evidence in the motion mask

/** A picture in RGBA, w by h, made k times smaller: how light, and how warm, each part is, 0…255. All dots are averaged, or the noise of a dark picture stays in. */
export function shrink(px, w, h, k) {
  const W = w / k | 0, H = h / k | 0, grey = new Uint8Array(W * H), tint = new Uint8Array(W * H), n = k * k;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let r = 0, g = 0, b = 0; for (let v = 0; v < k; v++) for (let u = 0, i = ((y * k + v) * w + x * k) * 4; u < k; u++, i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; } grey[y * W + x] = (r * 2 + g * 5 + b) / n / 8 + 0.5; tint[y * W + x] = Math.max(0, Math.min(255, 128.5 + (r - b) / n)); }
  return { grey, tint, w: W, h: H };
}
/** Returns see(grey, w, h, tint) → { amount, spots: [{ x, y, amount }], changed }: up to `most` places, the fullest first; x and y 0…1 across the picture, amount how full.
    changed(x0, y0, x1, y1, ago): how much of that part of the picture is not what it was so many pictures ago, 0…1, or null if that is too long ago. */
export function createMotion({ most = 3 } = {}) {
  let book = []; // the last pictures, light and warmth, the newest first
  // Scratch space can be shared. Only the smoothed pictures live on in changed().
  const MID = 255 * FINE, tally = new Uint32Array(MID * 2 + 1);
  let width, height, r, mask, sums;
  /** Every dot averaged with its neighbours: a dark picture crawls with noise. */
  const calm = (g, w, h) => { const o = new Uint16Array(g.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; r[i] = g[x ? i - 1 : i] + 2 * g[i] + g[x < w - 1 ? i + 1 : i]; } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = ((r[y ? i - w : i] + 2 * r[i] + r[y < h - 1 ? i + w : i]) * FINE) >> 4; } return o; };
  /** How far apart the dark and the light parts are, against a picture in good light: 0.2…1. */
  const contrast = g => { tally.fill(0); for (let i = 0; i < g.length; i++) tally[g[i]]++; const at = share => { let k = 0; for (let s = tally[0]; s < g.length * share; s += tally[++k]); return k; }; return Math.min(1, Math.max(0.2, (at(0.9) - at(0.1)) / FINE / WIDE)); };
  /** How much two pictures differ in most places. The camera brightens and darkens by itself: that is not movement. */
  function apart(now, a) {
    const n = now.length; tally.fill(0); for (let i = 0; i < n; i++) tally[now[i] - a[i] + MID]++;
    let shift = 0, sum = 0; while (sum + tally[shift] < n / 2) sum += tally[shift++]; shift -= MID;
    let noise = 0, k = 0; for (sum = 0; ; k++) { sum += (tally[shift + k + MID] || 0) + (k ? tally[shift - k + MID] || 0 : 0); if (sum >= n / 2) { noise = k; break; } }
    return { shift, noise };
  }
  return function see(grey, w, h, tint = null) {
    if (width !== w || height !== h) {
      width = w; height = h; book = [];
      r = new Uint16Array(w * h);
      mask = new Uint8Array(w * h);
      sums = new Uint32Array((w + 1) * (h + 1));
    }
    const now = [grey, tint].filter(Boolean).map(g => calm(g, w, h)), rough = 7 * FINE * contrast(now[0]);
    if (book[0]?.length !== now.length) book = [];
    book.unshift(now); if (book.length > BOOK) book.pop();
    const pages = [...book], [, a, b] = pages, cache = [];
    // Exposure can change between any two pictures. Measure each pair only once,
    // even when the game checks several parts of the same earlier picture.
    const against = ago => cache[ago] ??= now.map((g, c) => apart(g, pages[ago][c]));
    const changed = (x0, y0, x1, y1, ago) => {
      const old = pages[ago]; if (!old) return null; const by = against(ago); let all = 0, n = 0;
      for (let y = Math.max(0, Math.round(y0 * h)); y < Math.min(h, y1 * h); y++) for (let x = Math.max(0, Math.round(x0 * w)); x < Math.min(w, x1 * w); x++) { const i = y * w + x; n++; if (now.some((g, c) => Math.abs(g[i] - old[c][i] - by[c].shift) > rough + 3 * by[c].noise)) all++; } return n ? all / n : null;
    };
    if (!a) return { amount: 0, spots: [], changed };
    // new here: different from the last picture and from the one before it, else it is only the place something left
    const n = w * h, cols = w + 1;
    const bw = Math.round(BOX[0] * w), bh = Math.round(BOX[1] * h), min = FULL * bw * bh;
    mask.fill(0);
    let all = 0, faint = 0;
    for (let c = 0; c < now.length; c++) {
      const g = now[c];
      const p = a[c], q = b?.[c], prev = against(1)[c], least = rough + 3 * prev.noise;
      const older = q && against(2)[c], limit = q && rough + 3 * older.noise;
      for (let i = 0; i < n; i++) {
        const d = g[i] - p[i] - prev.shift;
        if (Math.abs(d) <= least / 2 || mask[i] === MOVED) continue;
        const e = q && g[i] - q[i] - older.shift;
        if (Math.abs(d) > least && (!q || Math.abs(e) > limit)) {
          if (mask[i] === FAINT) faint--;
          mask[i] = MOVED; all++;
        } else if (!mask[i] && q && d * e > 0 && Math.abs(e) > limit * 1.5) {
          mask[i] = FAINT; faint++;
        }
      }
    }
    // At 60 Hz a blurred edge may change little in one frame but keep changing
    // over two. Let these dots fill out a near miss, never start one on their own.
    const cutoff = all >= min / 2 && all < min ? FAINT : MOVED;
    if (cutoff === FAINT) all += faint;
    const amount = all / n, spots = [];
    if (amount > ALL || all < min) return { amount, spots, changed };
    // An integral image for counting dots. Only the few winning boxes need a centre of mass.
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0, j = (y + 1) * cols + 1; x < w; x++, j++) {
        if (mask[y * w + x] >= cutoff) row++;
        sums[j] = sums[j - cols] + row;
      }
    }
    while (spots.length < most) {
      let top = 0, i, j;
      for (let y = 0; y <= h - bh; y++) scan: for (let x = 0; x <= w - bw; x++) {
        const a = y * cols + x, b = a + bh * cols;
        const v = sums[b + bw] - sums[a + bw] - sums[b] + sums[a];
        if (v <= top || v < min) continue;
        for (let p = 0; p < spots.length; p++) {
          if (Math.abs(spots[p].i - x) < bw && Math.abs(spots[p].j - y) < bh) continue scan;
        }
        top = v; i = x; j = y;
      }
      if (!top) break;
      let sx = 0, sy = 0, strong = 0;
      for (let y = j; y < j + bh; y++) for (let x = i; x < i + bw; x++) {
        const value = mask[y * w + x];
        if (value >= cutoff) { sx += x; sy += y; }
        if (value === MOVED) strong++;
      }
      // A moving speck elsewhere must not turn a fading shadow into a hand.
      if (strong < min / 2) break;
      spots.push({ i, j, x: (sx / top + 0.5) / w, y: (sy / top + 0.5) / h, amount: top / (bw * bh) });
    }
    return { amount, spots, changed };
  };
}
