import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotion } from '../src/motion.js';
import { createHands } from '../src/swing.js';

// At this scale the camera sees 80 by 45 cm. A vertical forearm under the palm
// can fall outside a second motion box even when the whole arm is in the picture.
const W = 96, H = 54;
function frame(x, sleeve) {
  const grey = new Uint8Array(W * H).fill(110);
  if (x === null) return grey;
  const centre = W * (0.5 - x / 80);
  for (let j = 18; j < (sleeve ? H : 35); j++) {
    const width = j < 35 ? 12 : 8;
    for (let i = 0; i < W; i++) {
      const coverage = Math.max(0, Math.min(1, (width / 2 + 1 - Math.abs(i - centre)) / 2));
      grey[j * W + i] += Math.round(60 * coverage);
    }
  }
  return grey;
}

function player(side, sleeve = false) {
  const hands = createHands({ one: true }), see = createMotion();
  const palm = Array.from({ length: 21 }, (_, i) => [2 * (i % 5) - 4, 4 * Math.floor(i / 5) - 8]);
  const image = palm.map(([x, y]) => ({ x: 0.5 - (25 * side + x) / 80, y: 0.5 - y / 45 }));
  const world = palm.map(([x, y]) => ({ x: -x / 100, y: -y / 100, z: 0 }));
  const read = (time, found) => hands.feed({
    time, w: 1280, h: 720, side: [side > 0 ? 'Right' : 'Left'],
    image: found ? [image] : [], world: found ? [world] : [],
  });
  hands.begin(side);
  for (let t = 0; t <= 500; t += 50) {
    hands.feedBlur(t, see(frame(25 * side, sleeve), W, H), 1280, 720);
    read(t, true);
  }
  // The reader loses the hand. Only actual image differences can locate it now.
  return (t, positions, step = 33) => {
    const hits = [], counts = [];
    for (const x of positions) {
      const motion = see(frame(x === null ? null : x * side, sleeve), W, H);
      counts.push(motion.spots.length);
      hits.push(...hands.feedBlur(t, motion, 1280, 720), ...read(t, false));
      t += step;
    }
    return { hits, counts };
  };
}

test('a hand crossing in one motion box counts once, and the return never counts', () => {
  for (const side of [1, -1]) for (const sleeve of [false, true]) {
    const play = player(side, sleeve);
    assert.deepEqual(play(550, [null, null, null]).hits, []);
    const pass = [28, 14, 0, -14, -28];
    const { hits, counts } = play(1400, pass);
    assert.deepEqual(counts, [1, 1, 1, 1, 1]);
    assert.deepEqual(hits.map(h => h.side), [side]);
    assert.ok(hits[0].dot, 'the reader gets the new position');
    assert.deepEqual(play(1600, [null, null, null]).hits, []);
    assert.deepEqual(play(2100, pass.toReversed()).hits, []);
    assert.deepEqual(play(2300, [null, null, null]).hits, []);
    assert.deepEqual(play(2900, pass).hits.map(h => h.side), [side]);
  }
});

test('the first difference image can still show where the palm was resting', () => {
  for (const side of [1, -1]) {
    const { hits, counts } = player(side)(533, [10, -15, -30]);
    assert.equal(counts[0], 2);
    assert.deepEqual(hits.map(h => h.side), [side]);
  }
});

test('a single spot needs a fast continuous path in the calibrated direction', () => {
  for (const [positions, step] of [
    [[25, -18], 33],                      // just two frames
    [[-28, -14, 0, 14, 28], 33],          // returning after an unseen swing
    [[25, 13, null, -12, -24], 33],       // broken track
    [[24, 12, 0, -12, -24], 50],          // slow drift
  ]) {
    const play = player(1);
    play(550, [null, null, null]);
    assert.deepEqual(play(1400, positions, step).hits, [], String(positions));
  }
});
