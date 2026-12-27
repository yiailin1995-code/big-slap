import test from 'node:test';
import assert from 'node:assert/strict';
import { createHands, createSwing } from '../src/swing.js';
import { dice, film, HABITS, judge } from './player.js';

const W = 1280, H = 720, k = 60 / 960;
const palm = [[0, -5], ...Array.from({ length: 4 }, (_, i) => [2 + i, -3 + i]),
  ...[2.5, 0.6, -1.2, -2.8].flatMap(b => [0, 1, 2, 3].map(j => [b, 4 + j * 2.6]))];
const spot = (x, y, amount) => ({ x: 0.5 - x / k / W, y: 0.5 - y / k / H, amount });

function player(side) {
  const hands = createHands({ one: true });
  const read = (time, x, { size = 1, model = 1, y = 0 } = {}) => hands.feed({
    time, w: W, h: H, side: [side > 0 ? 'Right' : 'Left'],
    image: x === null ? [] : [palm.map(([a, b]) => spot(side * x + a * size, y + b * size))],
    world: x === null ? [] : [palm.map(([a, b]) => ({ x: -a * model / 100, y: -b * model / 100, z: 0 }))],
  });
  const move = (time, x, arm = true) => {
    const spots = [spot(side * x, 0, 0.8)];
    if (arm) spots.push(spot(side * x, -15, 0.6));
    return hands.feedBlur(time, { amount: 0.1, spots }, W, H);
  };
  hands.begin(side);
  for (let i = 100; i <= 600; i += 50) read(i, 25);
  return { hands, read, move };
}

test('reopening the camera forgets the old hand, scale and pending direction', () => {
  const { hands, read } = player(1);
  hands.clear();
  assert.equal(hands.hand, null);
  assert.deepEqual(read(660, -22), []);
  assert.equal(hands.hand.swing.home, 0);
  assert.equal(hands.hand.sizes.length, 1);
  assert.ok(hands.hand.at.x < -20);
});

test('the glove bridges a dropped reading but disappears soon after a confirmed loss', () => {
  const { hands, read } = player(1);
  read(675, null);
  assert.ok(hands.shown(hands.hand, 715));
  assert.equal(hands.shown(hands.hand, 850), null);
  assert.equal(hands.outside(850), 'ready');
  assert.deepEqual(read(1280, 28), []);
  assert.ok(hands.shown(hands.hand, 1290).x > 25);
});

test('two frames of palm and forearm crossing the face count once, even if the first sample is already near the middle', () => {
  for (const side of [1, -1]) {
    const { hands, read, move } = player(side);
    assert.deepEqual(move(1300, 5), []);
    const hits = move(1333, -19);
    assert.deepEqual(hits.map(h => h.side), [side]);
    assert.ok(hits[0].power > 35);
    assert.deepEqual(read(1300, 25), [], 'an older result must not pull the glove back');
    assert.ok(side * hands.shown(hands.hand, 1360).x < -15);
    assert.deepEqual(read(1370, -21), []);
    assert.deepEqual(move(1400, -26), []);
    const head = player(side);
    assert.deepEqual([...head.move(1300, 5, false), ...head.move(1333, -19, false)], []);
  }
});

test('a palm reaching the cheek in one frame is scored without the pause that preceded it', () => {
  const swing = createSwing();
  swing.from(1);
  for (let t = 0; t <= 500; t += 50) swing.feed(t, { x: 27, y: 0, z: 60 });
  // The difference image can still contain the spot the hand just left.
  assert.equal(swing.feedBlur(533, { x: 26, y: 0 }), null);
  const hit = swing.feed(533, { x: 7, y: 0, z: 60 });
  assert.ok(hit.speed >= 600 && hit.power > 60);
  assert.equal(swing.feed(566, { x: -24, y: 0, z: 60 }), null);
});

test('a 38 ms crossing after a slow reading retains its power in both directions', () => {
  for (const side of [1, -1]) {
    const swing = createSwing();
    swing.from(side);
    for (const t of [0, 70, 140]) swing.feed(t, { x: 28 * side, y: 0, z: 60 });
    swing.feed(245, null);
    assert.equal(swing.feedBlur(260, { x: 18 * side, y: 0 }), null);
    const hit = swing.feedBlur(298, { x: -22 * side, y: 0 });
    assert.equal(hit.side, side);
    assert.ok(hit.power >= 65 && hit.power < 100);
  }
});

test('a missed first strike cannot turn all the return movements into slaps', () => {
  for (const side of [1, -1]) {
    const { move } = player(side);
    const pass = (t, x) => [...move(t, x), ...move(t + 33, 0), ...move(t + 66, -x)].map(h => h.side);
    assert.deepEqual(pass(1400, -25), []);
    assert.deepEqual(pass(2100, 25), [side]);
    assert.deepEqual(pass(2800, -25), []);
    assert.deepEqual(pass(3500, 25), [side]);
  }
});

// A high wind-up, a wide low smear across the cheek, then the shoulder on
// the starting side. These are synthetic motion boxes, in camera coordinates.
function diagonal(side) {
  const p = player(side);
  const frame = (t, amount, ...boxes) => p.hands.feedBlur(t, {
    amount, spots: boxes.map(([x, y, amount]) => ({ x: 0.5 - side * x, y, amount })),
  }, W, H);
  const raise = t => [
    ...frame(t, 0.08, [0.31, 0.39, 0.7]),
    ...frame(t + 35, 0.11, [0.36, 0.54, 0.85], [0.39, 0.27, 0.5]),
  ];
  const cross = t => frame(t, 0.27, [0.37, 0.81, 0.95], [-0.09, 0.83, 0.87], [0.07, 0.8, 0.72]);
  return { ...p, frame, raise, cross };
}

test('a blurred diagonal lands at the crossing, without a second hit on reacquisition or return', () => {
  for (const side of [1, -1]) {
    const { hands, read, raise, cross, frame } = diagonal(side);
    assert.deepEqual(raise(750), []);
    const hits = cross(850);
    assert.deepEqual(hits.map(h => [h.side, h.push]), [[side, false]]);
    assert.ok(hits[0].power > 20);
    assert.deepEqual(read(815, 30), [], 'late palm from before contact');
    for (const t of [885, 935, 1010]) {
      assert.deepEqual(frame(t, 0.14, [0.4, 0.81, 0.96], [0.22, 0.78, 0.7]), []);
      assert.deepEqual(read(t, null), []);
      assert.ok(hands.shown(hands.hand, t).x * side <= 0, 'the glove must not follow the trailing sleeve');
    }
    assert.deepEqual(read(1170, -23, { y: -13 }), []);
    assert.deepEqual(cross(1240), [], 'the low return has no raised wind-up');
    assert.deepEqual(read(1380, 25), []);
    assert.equal(hands.hand.swing.back, false);
    assert.deepEqual(raise(1510), []);
    assert.deepEqual(cross(1610).map(h => h.side), [side]);
  }
});

test('no diagonal from a single edge flash, a vertical drop, or a bystander on the opposite edge', () => {
  for (const side of [1, -1]) {
    const { raise, frame, cross, read, hands } = diagonal(side);
    assert.deepEqual(cross(750), []);
    assert.deepEqual(raise(1120), []);
    assert.deepEqual(frame(1230, 0.23, [0.38, 0.84, 0.95], [0.22, 0.8, 0.9]), []);
    assert.deepEqual(frame(1300, 0.12, [0.39, 0.48, 0.72], [-0.38, 0.72, 0.45], [-0.23, 0.7, 0.4]), []);
    assert.deepEqual(read(1330, null), []);
    assert.deepEqual(hands.update(1350), []);
  }
});

test('a slow camera may split a low diagonal across two exposures', () => {
  for (const side of [1, -1]) {
    const { frame, read } = diagonal(side);
    assert.deepEqual(frame(670, 0.09, [0.34, 0.35, 0.7]), []);
    assert.deepEqual(frame(735, 0.13, [0.36, 0.43, 0.7]), []);
    assert.deepEqual(frame(800, 0.17, [0.35, 0.81, 0.94], [0.19, 0.82, 0.85]), []);
    assert.deepEqual(frame(865, 0.12, [-0.18, 0.85, 0.65]).map(h => h.side), [side]);
    assert.deepEqual(read(930, -16), []);
    const other = diagonal(side);
    assert.deepEqual(other.frame(690, 0.06, [-0.4, 0.8, 0.35]), []);
    assert.deepEqual(other.read(750, null), []);
  }
});

test('a palm below the chin can have crossed at cheek height, but a low pass misses', () => {
  for (const side of [1, -1]) for (const y of [12, -30]) {
    const swing = createSwing();
    swing.from(side);
    for (const t of [0, 60, 120]) swing.feed(t, { x: 30 * side, y, z: 80 });
    swing.feed(170, null);
    const hit = swing.feed(230, { x: -16 * side, y: -31, z: 55 });
    assert.equal(hit?.side, y > 0 ? side : undefined);
  }
});

test('a one-frame depth drop cannot fake a push or flash a near-camera warning', () => {
  for (const x of [0, 12, 23]) {
    const { hands, read } = player(1);
    for (let t = 900; t <= 1500; t += 60) read(t, x);
    assert.deepEqual(read(1550, x, { model: 0.4 }), []);
    assert.deepEqual(hands.update(1590), []);
    assert.ok(hands.shown(hands.hand, 1590).z > 55);
    assert.deepEqual(read(1610, x), []);
    assert.equal(read(1660, x, { size: 1.85, y: x === 12 ? 13 : 0 }).some(h => h.push), x === 0);
  }
});

test('a short return unlocks a second diagonal even after a long absence', () => {
  for (const side of [1, -1]) {
    const { read } = player(side);
    const hits = [];
    for (const t of [6100, 6500, 6900]) {
      hits.push(...read(t, 10, { y: 12 }), ...read(t + 60, 10, { y: 12 }));
      hits.push(...read(t + 105, -8, { y: -9 }), ...read(t + 190, 10, { y: 12 }));
    }
    assert.deepEqual(hits.map(h => h.side), [side, side, side]);
  }
});

test('holding a low follow-through for over a second never turns the return into a backhand', () => {
  for (const side of [1, -1]) {
    const { hands, read } = player(side);
    const hits = [...read(680, -23, { y: -14 })];
    for (let t = 720; t <= 2050; t += 50) hits.push(...read(t, -23, { y: -14 }));
    hits.push(...read(2120, 25), ...read(2190, 25));
    assert.deepEqual(hits.map(h => h.side), [side]);
    assert.equal(hands.hand.swing.home, side);
    assert.equal(hands.hand.swing.back, false);
    assert.deepEqual(read(2280, -23).map(h => h.side), [side]);
  }
});

test('a deliberate backhand at face height does not change the next wind-up side', () => {
  for (const side of [1, -1]) {
    const { hands, read } = player(side);
    assert.equal(read(680, -25)[0]?.side, side);
    for (let t = 740; t <= 1700; t += 40) read(t, -25);
    assert.equal(read(1780, 25)[0]?.side, -side);
    assert.equal(hands.hand.swing.home, side);
    for (const t of [1850, 1900, 1950, 2000]) read(t, 25);
    assert.equal(read(2080, -25)[0]?.side, side);
  }
});

test('the palm can grow on the way across without spending the swing on a push', () => {
  for (const side of [1, -1]) {
    const { hands, read } = player(side);
    const hits = [...read(645, 12, { size: 1.8 }), ...hands.update(655), ...read(710, -16, { size: 1.5, y: -8 })];
    assert.deepEqual(hits.map(h => [h.side, h.push]), [[side, false]]);
    assert.equal(hands.hand.swing.back, true);
  }
});

test('a clipped wrist below the picture cannot recalibrate distance or score twice', () => {
  const { hands, read } = player(1);
  const hits = [...read(690, -20, { y: -14 })];
  for (let t = 740; t < 1900; t += 50) hits.push(...read(t, -20, { y: -16, size: 1.9 }));
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hands.shown(hands.hand, 1890).z - 60) < 1);
});

test('a corrected camera scale cannot send a stationary palm across the cheek', () => {
  for (const side of [1, -1]) {
    const swing = createSwing();
    swing.from(side);
    for (const t of [0, 50, 100, 150]) swing.feed(t, { x: 44 * side, y: 0, z: 60, scale: 160 });
    assert.equal(swing.feed(200, { x: 22 * side, y: 0, z: 60, scale: 80 }), null);
    assert.equal(swing.update(250), null);
    assert.equal(swing.speed.x, 0);
    assert.equal(swing.feed(290, { x: -18 * side, y: 0, z: 60, scale: 80 })?.side, side);
  }
});

test('motion on two low edges after leaving the frame cannot score as a swing', () => {
  for (const side of [1, -1]) {
    const { frame, read } = diagonal(side);
    read(800, null);
    assert.deepEqual(frame(1900, 0.09, [0.32, 0.83, 0.36]), []);
    assert.deepEqual(frame(2050, 0.18, [0.04, 0.43, 0.7], [-0.44, 0.89, 0.6]), []);
    assert.deepEqual(frame(2090, 0.06, [-0.42, 0.87, 0.54], [0.08, 0.44, 0.35]), []);
  }
});

test('a fast sleeve under the palm cannot re-arm the hand still on the far side', () => {
  for (const side of [1, -1]) {
    const { read, frame, hands } = diagonal(side);
    assert.equal(read(680, -24)[0]?.side, side);
    assert.deepEqual(read(950, -23), []);
    assert.deepEqual(frame(990, 0.09, [-0.27, 0.52, 0.84]), []);
    assert.deepEqual(frame(1020, 0.12, [-0.25, 0.51, 0.78], [-0.05, 0.85, 0.66]), []);
    assert.ok(hands.hand.dash, 'the lower patch is moving towards the starting side');
    assert.deepEqual(read(1030, null), []);
    assert.equal(hands.hand.swing.back, true);
    assert.deepEqual(frame(1080, 0.08, [-0.2, 0.52, 0.75]), []);
    assert.deepEqual(read(1090, -17), []);
  }
});

test('a fast level swing can leave the palm, sleeve and centre visible in only one frame', () => {
  for (const side of [1, -1]) {
    const { frame, raise } = diagonal(side);
    assert.deepEqual(raise(630), []);
    const hits = frame(705, 0.24, [0.35, 0.48, 0.95], [0.22, 0.82, 0.65], [0.01, 0.42, 0.62]);
    assert.deepEqual(hits.map(h => [h.side, h.push]), [[side, false]]);
  }
});

// Exercise the single-hand mode used by the page. Report both misses and extras: simply
// lowering the threshold would reward the return stroke, especially with a slow reader.
const slow = { fps: 24, reader: [90, 144], exposure: 30 };
for (const [habit, settings, miss, extra] of [
  ['快速連打', slow, 0.05, 0.02],
  ['揮很快', slow, 0.12, 0.09],
  ['兩邊都出畫面連打', { wide: false, reader: [36, 60] }, 0.12, 0.02],
]) test(`single hand under load: ${habit}`, t => {
  let total = 0, missed = 0, extras = 0;
  const late = [];
  for (let seed = 1; seed <= 100; seed++) {
    const arms = HABITS[habit](dice(seed)), strikes = arms.flatMap(a => a.strikes);
    const hits = film(arms, { ...settings, one: true, seed, size: 1.15 });
    const r = judge(hits, strikes);
    total += strikes.length; missed += r.missed; extras += r.extra;
    late.push(...r.late);
  }
  late.sort((a, b) => a - b);
  t.diagnostic(`${missed} missed of ${total}, ${extras} extra, median delay ${Math.round(late[Math.floor(late.length / 2)])} ms`);
  assert.ok(missed <= total * miss && extras <= total * extra);
});
