import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotion } from '../src/motion.js';

const W = 96, H = 54;
// A hand with a soft horizontal edge, as seen during an exposure.
function shot(x, light = 0, contrast = 12, width = 12, blur = 2) {
  const grey = new Uint8Array(W * H).fill(110 + light);
  for (let y = 16; y < 30; y++) for (let u = 0; u < W; u++) {
    const coverage = Math.min(1, Math.max(0, (width / 2 + blur / 2 - Math.abs(u - x)) / blur));
    grey[y * W + u] += Math.round(coverage * contrast);
  }
  return grey;
}

test('an exposure step during a fast pass leaves no second spot at the previous position', () => {
  for (const light of [-12, 12]) {
    const see = createMotion();
    see(shot(10), W, H);
    see(shot(30, light), W, H);
    const { spots } = see(shot(50, light), W, H);
    assert.equal(spots.length, 1);
    assert.ok(Math.abs(spots[0].x * W - 50) < 2);
  }
});

test('a low-contrast blurred hand stays visible across small steps in both directions', () => {
  for (const side of [1, -1]) {
    const see = createMotion();
    const move = x => see(shot(x, 0, 3, 8, 4), W, H).spots;
    const start = 48 - 21 * side;
    move(start); move(start); move(start + 3 * side);
    for (let i = 2; i <= 12; i++) {
      const x = start + 3 * i * side, spots = move(x);
      assert.equal(spots.length, 1);
      assert.ok(Math.abs(spots[0].x * W - x) < 2.5);
    }
    assert.equal(move(start + 36 * side).length, 0);
  }
});

test('a patch slowly brightening in place cannot trigger weak motion by itself', () => {
  const see = createMotion();
  for (let i = 0; i < 20; i++) {
    const grey = new Uint8Array(W * H).fill(70);
    grey.fill(180, 0, W * 12);
    for (let y = 16; y < 35; y++) grey.fill(70 + i * 6, y * W + 10, y * W + 40);
    // A small light flashes in a different part of the room.
    for (let y = 42; y < 48; y++) grey.fill(70 + i % 3 * 50, y * W + 78, y * W + 84);
    assert.equal(see(grey, W, H).spots.length, 0);
  }
});

test('rotating a camera resets motion history and preserves previous change queries', () => {
  const see = createMotion();
  see(shot(20), W, H);
  const old = see(shot(60), W, H);
  const next = see(shot(20), H, W);
  assert.deepEqual(next.spots, []);
  assert.equal(next.changed(0, 0, 1, 1, 1), null);
  assert.equal(old.changed(0.18, 0.35, 0.23, 0.45, 1), 1);
  assert.equal(old.changed(0.4, 0.35, 0.5, 0.45, 1), 0);
});
