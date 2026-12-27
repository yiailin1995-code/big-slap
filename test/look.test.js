import test from 'node:test';
import assert from 'node:assert/strict';
import { createLook } from '../src/look.js';

const W = 1280, H = 720;

// Hold a hand up, sweep diagonally down across the face and lose the
// landmarks near the far edge. No frame difference survives the return.
function crossing(side = 'Right', moving = false, clipped = false) {
  const look = createLook(), other = side === 'Right' ? 'Left' : 'Right';
  const palm = (x, y, label = side, size = 180) => {
    if (side === 'Left') x = W - x;
    const image = [-1, 1].map(k => ({ x: (x + k * size / 2) / W, y: (y + k * size / 2) / H }));
    return { x, y, image, side: label };
  };
  const start = palm(250, 300), landing = clipped ? palm(620, 335, side, 70) : palm(890, 600, side, 95);
  const back = palm(210, 270), bystander = palm(1100, 290, other);
  function read(t, hand, moved = [], cropOnly = false) {
    return look.read(t, W, H, moved, {
      whole: () => hand && !cropOnly ? [hand] : [],
      near: q => hand && hand.x > q.x && hand.x < q.x + q.s && hand.y > q.y && hand.y < q.y + q.s ? [hand] : [],
      forget() {},
    }).hand;
  }
  look.aim(true);
  for (let t = 0; t <= 600; t += 50) read(t, start);
  look.aim(false);
  const takeoff = moving ? palm(470, 300, side, 110) : start;
  if (moving) assert.equal(read(650, takeoff), takeoff);
  assert.equal(read(700, landing, [
    { t: 650, x: takeoff.x / W, y: takeoff.y / H },
    { t: 700, x: landing.x / W, y: landing.y / H },
  ]), landing);
  return { read, back, palm, bystander, other };
}

test('a nearby bystander does not block two consistent returns to the calibrated side', () => {
  for (const side of ['Left', 'Right']) {
    const { read, back, bystander } = crossing(side);
    for (let t = 750; t < 1200; t += 50) assert.equal(read(t, bystander), null);
    assert.equal(read(1200, back), null);
    assert.equal(read(1250, back), back);
    assert.equal(read(1300, bystander), null);
  }
});

test('a run of flipped labels while resting cannot invert the locked hand', () => {
  for (const side of ['Right', 'Left']) {
    const { read, palm, other, back } = crossing(side);
    // The palm is still at the bottom corner after the slap. A long run
    // of detections at the same position disagrees with the original label.
    assert.ok(read(750, palm(890, 600, side, 95)));
    const edge = palm(890, 600, other, 95);
    for (let t = 800; t <= 1450; t += 50) assert.equal(read(t, edge)?.side, side);
    const x = side === 'Right' ? 890 : W - 890;
    assert.equal(read(1500, back, [
      { t: 1470, x: x / W, y: 600 / H },
      { t: 1500, x: back.x / W, y: back.y / H },
    ]), back, 'the first clear return must be accepted without a timeout');
  }
});

test('after a confirmed crossing, two views restore the landing before the normal absence timeout', () => {
  for (const side of ['Right', 'Left']) {
    const look = createLook();
    const palm = x => ({ side, image: [{ x: x - 0.05, y: 0.55 }, { x: x + 0.05, y: 0.84 }] });
    const start = side === 'Right' ? 0.18 : 0.82;
    const read = (t, hand) => look.saw(t, [hand], look.next(t, W, H)).hand;
    for (let t = 0; t <= 400; t += 40) read(t, palm(start));
    look.follow(435, 0.5, 0.6);
    assert.equal(read(490, palm(1 - start)), -1);
    assert.equal(read(530, palm(1 - start)), 0);
  }
});

test('a crop checks the original raised hand position even if it was last seen moving inward', () => {
  const { read, back, bystander } = crossing('Right', true);
  assert.equal(read(1200, bystander), null);
  let found;
  for (let t = 1250; t <= 1400 && !found; t += 50) found = read(t, back, [], true);
  assert.equal(found, back);
});

test('one wrong label in a blur at home requires a further independent sighting', () => {
  const { read, back, other } = crossing();
  assert.equal(read(1200, { ...back, side: other }), null);
  assert.equal(read(1250, back), null);
  assert.equal(read(1300, back), null);
  assert.equal(read(1350, back), back);
});

test('a persistent rival at home, another location and a tiny detection cannot take over', () => {
  for (const kind of ['rival', 'elsewhere', 'tiny', 'wrong']) {
    const { read, back, bystander, other, palm } = crossing();
    const visitor = kind === 'rival' ? { ...back, side: other } : bystander;
    for (let t = 750; t < 1200; t += 50) assert.equal(read(t, visitor), null);
    const candidate = { rival: back, elsewhere: palm(720, 130), tiny: palm(215, 280, 'Right', 45), wrong: { ...back, side: other } }[kind];
    for (let t = 1200; t < 1950; t += 50) assert.equal(read(t, candidate), null, kind);
  }
});

test('after a clipped mid-swing reading, a steady open palm is found on either side', () => {
  for (const side of ['Right', 'Left']) for (const [x, y, size] of [[1080, 540, 245], [190, 285, 310]]) {
    const { read, palm } = crossing(side, false, true);
    const held = palm(x, y, side, size);
    assert.equal(read(1200, held), null);
    assert.equal(read(1250, held), null);
    assert.equal(read(1300, held), held);
  }
});

test('a brief wrong label on the far side cannot keep the landing crop aimed at home', () => {
  for (const side of ['Right', 'Left']) {
    const { read, palm, other } = crossing(side, false, true);
    const held = palm(1090, 550, side, 240);
    assert.equal(read(770, { ...held, side: other }), null);
    let found;
    for (let t = 820; t <= 1500 && !found; t += 50) found = read(t, held, [], true);
    assert.equal(found, held);
  }
});

test('an unstable or implausibly small landing cannot recover a lost track', () => {
  for (const sizes of [[95, 250], [42, 42]]) {
    const { read, palm } = crossing('Right', false, true);
    for (let i = 0; i < 12; i++) assert.equal(read(1200 + 50 * i, palm(1090, 550, 'Right', sizes[i % 2])), null);
  }
});

test('a second hand established on the landing side cannot inherit the track after a label flip', () => {
  const { read, palm, other, back } = crossing('Right', false, true);
  const rival = palm(1090, 550, other, 240);
  for (let t = 750; t < 1300; t += 50) assert.equal(read(t, rival), null);
  for (let t = 1300; t < 1700; t += 50) assert.equal(read(t, { ...rival, side: 'Right' }), null);
  let found;
  for (let t = 1700; t <= 1900 && !found; t += 50) found = read(t, back);
  assert.equal(found, back, 'the original hand still recovers at home');
});
