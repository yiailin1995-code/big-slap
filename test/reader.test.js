import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalm, measure } from '../src/calm.js';
import { createLook } from '../src/look.js';

test('a clean dim picture is brightened throughout, without changing alpha', () => {
  const px = new Uint8ClampedArray(12 * 8 * 4), calm = createCalm();
  for (let i = 0; i < px.length; i += 4) px.set([60, 60, 60, 255], i);
  px.set([25, 105, 140, 238], px.length - 4);
  const dim = measure(px, 12, 8);
  assert.equal(dim.gain, 2);
  assert.equal(calm.apply(px, 12, 8, dim), true);
  assert.deepEqual([...px.slice(0, 4)], [120, 120, 120, 255]);
  assert.deepEqual([...px.slice(-4)], [50, 210, 255, 238]);
  assert.equal(calm.apply(px, 12, 8, measure(px, 12, 8)), false, 'skip the write in good light');
});

test('noise reduction can change resolution and clear between camera sessions', () => {
  const calm = createCalm();
  for (const [w, h] of [[12, 8], [12, 8], [8, 12], [9, 6]]) {
    const px = new Uint8ClampedArray(w * h * 4).fill(32);
    for (let i = 3; i < px.length; i += 4) px[i] = 255;
    assert.equal(calm.apply(px, w, h, { noise: 4, gain: 2 }), true);
    assert.ok(px.every((p, i) => p === (i % 4 === 3 ? 255 : 64)));
  }
  calm.clear();
  const next = new Uint8ClampedArray(9 * 6 * 4).fill(33);
  calm.apply(next, 9, 6, { noise: 4, gain: 2 });
  assert.equal(next[0], 66, 'nothing left from the previous session');
});

// A single-hand reader. Like a small or partially obscured hand, a return at
// the edge may only be visible in a crop, even with movement in that frame.
const W = 1280, H = 720;
const hand = (x, side = 'Right', size = 180) => ({
  x, side, image: [-1, 1].map(i => ({ x: (x + i * size / 2) / W, y: 0.5 + i * size / 2 / H })),
});
function setup() {
  const look = createLook();
  const read = (t, palm, { moved = [], cropOnly = false } = {}) => {
    let calls = 0;
    const { hand } = look.read(t, W, H, moved, {
      whole() { calls++; return palm && !cropOnly ? [palm] : []; },
      near(q) { calls++; return palm && palm.x > q.x && palm.x < q.x + q.s ? [palm] : []; },
      forget() { calls++; },
    });
    return { hand, calls };
  };
  for (let t = 0; t <= 300; t += 50) read(t, hand(220));
  read(350, null);
  return read;
}

test('fresh movement at the returning edge directs the next crop', () => {
  const read = setup(), returned = hand(1130);
  read(750, null);
  const moved = [{ t: 795, x: 1110 / W, y: 0.5 }];
  assert.equal(read(800, returned, { moved, cropOnly: true }).hand, returned);
});

test('at 20 readings per second a return on the opposite edge takes at most one extra frame', () => {
  for (const cropOnly of [true, false]) {
    const read = setup(), returned = hand(1130);
    for (let t = 400; t < 800; t += 50) read(t, null);
    const moved = cropOnly ? [{ t: 795, x: 1110 / W, y: 0.5 }] : [];
    const first = read(800, returned, { moved, cropOnly });
    assert.equal(first.hand ?? read(850, returned, { cropOnly }).hand, returned);
  }
});

test('two separate sightings can recover the same hand after a gap without frame differences', () => {
  const read = setup(), returned = hand(1040);
  assert.deepEqual(read(810, hand(1090)), { hand: null, calls: 1 });
  assert.deepEqual(read(870, returned), { hand: returned, calls: 1 });
});

test('a single detection, a repeat in the same frame or an expired sighting cannot move the track', () => {
  const read = setup(), returned = hand(1050);
  for (const t of [800, 800, 1100]) assert.equal(read(t, returned).hand, null);
  assert.equal(read(1150, returned).hand, returned);
});

test('the new location needs consistent evidence and cannot override a hand lock', () => {
  for (const other of [hand(1050, 'Left'), hand(1050, 'Right', 40)]) {
    const read = setup();
    for (let t = 810; t < 1300; t += 50) assert.equal(read(t, other).hand, null);
  }
  const read = setup();
  assert.equal(read(810, hand(1050)).hand, null);
  assert.equal(read(860, hand(1050, 'Left')).hand, null);
  assert.equal(read(910, hand(1050)).hand, null, 'the other hand was just seen here');
});

test('the next crop includes motion returning at the top, bottom or a far corner', () => {
  for (const [x, y] of [[0.6, 0.91], [0.62, 0.05], [0.96, 0.95]]) {
    const look = createLook();
    const read = t => look.saw(t, [hand(220)], look.next(t, W, H));
    for (let t = 0; t <= 300; t += 50) read(t);
    const missing = { whole: () => [], near: () => [] };
    look.read(350, W, H, [], missing);
    look.read(750, W, H, [], missing);
    const crop = look.next(800, W, H, [{ x, y, t: 795 }]);
    assert.ok(crop && crop.x <= x * W && x * W <= crop.x + crop.s);
    assert.ok(crop.y <= y * H && y * H <= crop.y + crop.s);
  }
});
