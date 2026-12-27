// Display only. Never feed the glove's coast, edge motion or return into the
// swing detector. All positions are in the same centimetres as hands.shown().
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mix = (a, b, k) => a + (b - a) * k;
function ease(t, a, b) {
  const k = clamp((t - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rim = (x, y) => Math.max(Math.abs(x), Math.abs(y)) >= 0.32;

// Motion boxes include the trailing sleeve. While the palm is readable, use
// the landmarks for small corrections. A strong, fast pass can lead at once.
function livePose(s, q, age) {
  const a = s.at, m = s.trace;
  if (!m || m.t <= s.seen + 5) return { x: q.x, y: q.y };
  const pass = m.amount > 0.52 && Math.abs(m.x - a.x) > 13 && a.x * m.x <= 0;
  const k = pass ? 1 : mix(0.2, 0.85, ease(age, 45, 145));
  const x = mix(a.x, m.x + clamp(q.x - m.x, -5, 5), k);
  const y = mix(a.y, m.y, Math.abs(m.y - a.y) > 12 && !pass ? k * 0.25 : k);
  return { x, y };
}

export function createGlove() {
  let frame, previous, last, seen, landing, edge, backAt, hidden, fromOpacity, across, outside;
  return {
    clear() { frame = previous = last = seen = landing = edge = backAt = hidden = fromOpacity = across = outside = null; },
    // Keep just two lists of motion centres, never the camera images.
    motion(t, m, w, h) {
      if (frame && t <= frame.t) return;
      previous = frame?.w === w && frame.h === h ? frame : null;
      frame = { t, w, h, spots: m.amount > 0.42 ? [] : m.spots };
    },
    sample(s, q, now, other = false) {
      if (!s?.pts || !s.at || !frame || !s.span) return q;
      const age = Math.max(0, now - s.seen), sx = frame.w * s.span, sy = frame.h * s.span;
      const hit = s.contact, through = hit && hit.t >= s.seen && now - hit.t < 420;
      const updated = seen !== s.seen;
      if (updated) {
        const gap = s.seen - seen;
        if (seen != null && (hidden || gap > 180)) {
          backAt = now;
          // A return on the opposite side can be connected under the chin
          // while the glove is still visible. Never play a phantom slap.
          across = gap > 320 && last && last.x * s.at.x < 0 && distance(last, s.at) > 25 ? last : null;
          fromOpacity = through ? 1 : last?.opacity ?? 0.25;
        }
        seen = s.seen;
        landing = edge = null;
        hidden = outside = false;
      }
      if (hidden) return null;

      const fresh = q && (updated || age < 140 || (s.trace?.t > s.seen && now - s.trace.t < 100 && !through));
      let p = fresh ? livePose(s, q, age) : updated ? s.at : last || s.at;
      // If the only observation was contact at mid-face, follow through briefly
      // towards the struck side. A palm reading immediately cancels this arc.
      if (through && age > 35 && !edge && (s.at.u == null || s.lost > s.seen || age > 130)) {
        landing ||= p;
        const k = ease(now - hit.t, 35, 200);
        const x = -hit.side * Math.max(0.29 * sx, 17, -hit.side * landing.x);
        p = { x: mix(landing.x, x, k),
          y: mix(landing.y, Math.min(landing.y, -0.29 * sy), k) };
      }

      // Once the landmarks are gone a single bright patch could be a head
      // or a sleeve. Require adjacent observations near the last position or
      // the landing corner. Continue only a short way inwards on the return.
      if (!other && age > 90 && age < 1200 && previous && previous.t > s.seen
        && frame.t - previous.t < 100 && now - frame.t < 100 && frame.t > (edge?.t ?? -Infinity)) {
        const base = edge || p;
        let best = Infinity;
        for (const dot of frame.spots) {
          const u = 0.5 - dot.x, v = 0.5 - dot.y;
          if (!rim(u, v) && (!edge || frame.t - edge.t > 110)) continue;
          if (through && hit.side * u > Math.min(-0.12, hit.side * base.x / sx + 0.04)) continue;
          const d = Math.hypot(u - base.x / sx, v - base.y / sy);
          // At impact follow the leading edge, not the nearer trailing sleeve.
          const cost = through ? d + hit.side * u : d;
          if (d > 0.205 || cost >= best || !previous.spots.some(o => Math.hypot(o.x - dot.x, o.y - dot.y) < 0.14)) continue;
          best = cost;
          edge = { t: frame.t, x: mix(base.x, u * sx, 0.65), y: mix(base.y, v * sy, 0.65) };
        }
      }
      if (edge && (!fresh || edge.t >= (s.trace?.t ?? s.seen))) p = edge;
      // Don't toggle between two timeouts when a moving wrist straddles the
      // threshold. Once the fade starts, a stray spot must not undo it.
      if (age < 350 || updated) outside ||= !!edge || rim(p.x / sx, p.y / sy) || !!landing;
      const until = outside ? 1450 : 650;
      if (age >= until) { hidden = true; last = null; return null; }
      const fade = ease(age, until - 300, until);
      const retreat = ease(age, 175, 610);
      // Blend the axes separately so a diagonal exit never switches abruptly
      // from a fully horizontal to a fully vertical offset at the corner.
      const tuck = u => Math.sign(u) * ease(Math.abs(u), 0.27, 0.40) * retreat;
      const returning = backAt != null && now - backAt < 110;
      const reset = !last && returning;
      if (through || !returning) across = null;
      let dip = 0;
      if (across) {
        const k = ease(now - backAt, -10, 90);
        dip = 4 * k * (1 - k);
        p = { x: mix(across.x, p.x, k), y: mix(across.y, p.y, k) };
      }
      const opacity = (1 - fade) * (returning ? mix(fromOpacity, 1, ease(now - backAt, 0, 95)) : 1);
      last = { x: p.x, y: p.y, opacity };
      return {
        ...last, z: s.depth ?? s.at.z, reset, returning, dip,
        // Tuck a missing glove towards the nearest screen edge, past the
        // normal camera clamp. Keep the palm visible for a short wind-up.
        tuckX: tuck(p.x / sx),
        tuckY: outside ? tuck(p.y / sy) : -retreat * 0.65,
      };
    },
  };
}
