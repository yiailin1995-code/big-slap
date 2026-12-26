import test from 'node:test';
import assert from 'node:assert/strict';
import { createPace, LEVELS } from '../src/pace.js';

test('while the camera is on, pictures come at an even 30 a second on 60 and 120 Hz screens', () => {
  for (const hz of [60, 120]) { const p = createPace(); let n = 0; for (let i = 0; i < hz * 2; i++) if (p.due(1000 + i * 1000 / hz)) n++; assert.ok(Math.abs(n / 2 - 30) <= 10 * (hz / 60 - 1) + 1, `${hz} Hz: ${n / 2}`); }
});
test('the picture gives way only when reading the hands stays slow, and never past the last level', () => {
  const p = createPace(); let t = 0; const go = (ms, n) => { let c = 0; for (let i = 0; i < n; i++) if (p.reading(ms, t += ms)) c++; return c; };
  assert.equal(go(65, 200), 0); assert.equal(go(600, 1), 0); assert.equal(go(65, 40), 0); assert.equal(p.level, 0, 'one hiccup is forgiven');
  assert.ok(go(200, 30) >= 1); go(400, 200); assert.equal(p.level, LEVELS.length - 1); go(45, 600); assert.ok(p.level < LEVELS.length - 1 && p.level >= 0, 'cooled down: the picture comes back'); p.reset(); assert.equal(p.level, 0);
});
