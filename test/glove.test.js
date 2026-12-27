import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlove } from '../src/glove.js';
import { createHands, createSwing } from '../src/swing.js';

// At this distance a 16:9 frame is 80 by 45 cm. Positive x is the
// player's right. Motion centres are measured in the unmirrored video.
const dot = (x, y) => ({ x: 0.5 - x / 80, y: 0.5 - y / 45, amount: 0.65 });
function setup(x, y) {
  const g = createGlove();
  const s = { span: 1 / 16, depth: 60, pts: [], seen: 0, at: { x, y, z: 60 } };
  const move = (t, ...spots) => g.motion(t, { spots, amount: spots.length * 0.04 }, 1280, 720);
  const show = (t, q = null, other) => g.sample(s, q, t, other);
  const read = (t, x, y) => {
    s.seen = t;
    s.at = { x, y, z: 60, u: dot(x, y).x };
    return show(t, s.at);
  };
  move(0);
  read(0, x, y);
  return { s, g, read, move, show };
}

test('all four edges stay visible during a one-second absence and blend on a nearby return', () => {
  for (const [x, y] of [[35, 0], [-35, 0], [10, -19], [10, 19]]) {
    const { show, read } = setup(x, y);
    for (let t = 30; t <= 1080; t += 30) {
      const p = show(t);
      assert.equal(p.opacity, 1);
      if (t > 620) assert.ok(p.tuckX * x + p.tuckY * y > 15);
    }
    const p = read(1100, x * 0.8, y * 0.8);
    assert.equal(p.opacity, 1);
    assert.ok(p.returning && !p.reset);
    assert.equal(show(1220).returning, false);
  }
});

test('the glove follows two-dimensional edge motion after the scoring track stops', () => {
  for (const sign of [1, -1]) {
    const { s, move, show } = setup(34 * sign, -2);
    const before = structuredClone(s);
    move(710, dot(34 * sign, -6));
    assert.equal(show(710).x, 34 * sign, 'one spot cannot move it');
    move(743, dot(30 * sign, -9));
    const p = show(743);
    assert.ok(sign * p.x < 33 && p.y < -5);
    move(776, dot(26 * sign, -7));
    assert.ok(sign * show(776).x < 30);
    assert.deepEqual(s, before, 'presentation cannot change the score input');
  }
});

test('a rival, an exposure change and a distant movement cannot take over a missing hand', () => {
  for (const cause of ['rival', 'light', 'far']) {
    const { g, move, show } = setup(33, 1);
    const a = dot(cause === 'far' ? -29 : 29, 3);
    move(650, a);
    g.motion(685, { spots: [a], amount: cause === 'light' ? 0.56 : 0.05 }, 1280, 720);
    assert.equal(show(685, null, cause === 'rival').x, 33);
  }
});

test('a blurred contact carries on to the landing corner, past the trailing sleeve', () => {
  for (const side of [1, -1]) {
    const { s, move, show, read } = setup(side * 28, 2);
    s.contact = { t: 30, side };
    s.seen = 30;
    s.at = { x: 0, y: 0, z: 60 };
    show(30, s.at);
    const end = show(230);
    assert.ok(end.x * side < -20 && end.y < -10);
    move(250, dot(-24 * side, -17), dot(-29 * side, -17));
    move(283, dot(-23 * side, -17), dot(-32 * side, -17));
    assert.ok(show(283).x * side < -27);
    assert.equal(show(940).opacity, 1);
    assert.equal(read(970, -28 * side, -19).x, -28 * side);
  }
});

test('an unobserved return from the other side stays low and rejoins within 100 ms', () => {
  const { show, read } = setup(-35, 2);
  show(720);
  assert.ok(read(750, 27, 3).x < -25);
  const mid = read(790, 26, 4);
  assert.ok(mid.dip > 0.96 && Math.abs(mid.x) < 6);
  const back = read(850, 26, 4);
  assert.equal(back.dip, 0);
  assert.equal(back.x, 26);
});

test('an extended absence fades out and a new palm fades in without replaying the old path', () => {
  const { show, read, move } = setup(32, 2);
  assert.ok(show(1300).opacity > 0.4 && show(1300).opacity < 0.6);
  assert.equal(show(1500), null);
  move(1540, dot(34, 2)); move(1570, dot(32, 2));
  assert.equal(show(1580), null);
  const next = read(1750, -18, 1);
  assert.ok(next.reset && next.x < 0 && next.opacity < 0.5);
  assert.equal(read(1850, -18, 1).opacity, 1);
});

test('a missing hand in the centre clears early and switching modes forgets all motion', () => {
  const { show, read, move, g } = setup(1, 0);
  assert.ok(show(250));
  assert.ok(show(510).opacity < 0.6);
  assert.equal(show(660), null);
  g.clear();
  move(700);
  const p = read(710, 26, 0);
  assert.equal(p.opacity, 1);
  assert.ok(!p.returning && !p.reset);
});

test('new positions are used even with a slow reader, while a noisy sleeve cannot jerk a fresh palm', () => {
  const { s, show } = setup(27, 0);
  s.trace = { t: 33, x: 15, y: -17, amount: 0.49 };
  const p = show(42, { x: 5, y: 0 });
  assert.ok(p.x > 22 && Math.abs(p.y) < 2);
  s.at = { x: 12, y: 2, z: 60 }; s.seen = 250;
  assert.equal(show(405, s.at).x, 12);
});

test('the ready cue requires a current, measured, rearmed hand', () => {
  const swing = createSwing();
  swing.from(1);
  const read = (t, x) => swing.feed(t, { x, y: 0, z: 60 });
  read(0, 28); read(80, 28);
  assert.ok(swing.ready(90));
  swing.feed(115, null);
  assert.ok(!swing.ready(120));
  swing.struck(165, 1, -24);
  assert.ok(!swing.ready(215));
  read(290, 28);
  assert.ok(!swing.ready(300), 'still in cooldown');
  read(400, 28);
  assert.ok(swing.ready(420));
  assert.ok(!swing.ready(610));
  swing.clear();
  assert.ok(!swing.ready(620));
});

test('an off-screen finger estimate cannot crumple a tracked hand', () => {
  const hands = createHands({ one: true });
  const palm = Array.from({ length: 21 }, (_, i) => [2 * (i % 5) - 4, 4 * Math.floor(i / 5) - 8]);
  const read = (time, x) => hands.feed({
    time, w: 1280, h: 720, side: ['Right'],
    image: [palm.map(([a, b]) => dot(x + a, b))],
    world: [palm.map(([a, b]) => ({ x: -a / 100, y: -b / 100, z: 0 }))],
  });
  read(0, 27);
  const before = hands.hand.pts;
  read(35, 39);
  assert.equal(hands.hand.pts, before);
  assert.ok(hands.hand.at.x > 36);
  read(110, 29);
  assert.notEqual(hands.hand.pts, before);
});

test('motion straddling a corner never flips the tuck from one axis to the other', () => {
  const { move, show } = setup(28, -15.75);
  let last = show(620);
  for (let i = 0; i < 8; i++) {
    const t = 650 + i * 33;
    move(t, dot(28, -15.75 + (i % 2 ? 0.8 : -0.8)));
    const p = show(t);
    assert.ok(Math.hypot(p.tuckX - last.tuckX, p.tuckY - last.tuckY) < 0.22);
    last = p;
  }
});

test('a hand returning on the wrong side is not ready for an immediate backhand', () => {
  for (const side of [1, -1]) {
    const swing = createSwing();
    swing.from(side);
    swing.feed(100, { x: side * 28, y: 0, z: 60 });
    swing.feed(300, null);
    swing.feed(900, { x: side * -28, y: 0, z: 60 });
    assert.equal(swing.ready(930), false);
    for (let t = 950; t < 1800; t += 50) swing.feed(t, { x: side * -28, y: 0, z: 60 });
    assert.equal(swing.ready(1780), true, 'a deliberate pause arms the backhand');
  }
});

test('a second palm blocks motion-only tracking until the camera is reset', () => {
  const hands = createHands({ one: true });
  hands.feed({ time: 100, image: [], other: true });
  assert.ok(hands.hasOther(950));
  hands.clear();
  assert.equal(hands.hasOther(1000), false);
});
