import test from 'node:test';
import assert from 'node:assert/strict';
import { readFrames } from '../src/camera.js';

// Control delivery and bitmap resolution separately. The camera can deliver several new pictures
// while createImageBitmap or the worker is still processing the previous one.
function camera(t) {
  const posted = [], motion = [], hands = [], captures = [];
  let next, cancelled, x, decoded = 0;
  const video = {
    videoWidth: 640, videoHeight: 360, readyState: 2,
    getVideoPlaybackQuality: () => ({ totalVideoFrames: decoded }),
    requestVideoFrameCallback(fn) { next = fn; return 10; },
    cancelVideoFrameCallback(id) { cancelled = id; },
  };
  const ctx = {
    drawImage() {},
    getImageData(_, __, w, h) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 45; y < 115; y++) data.fill(240, (y * w + x) * 4, (y * w + x + 42) * 4);
      return { data };
    },
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  globalThis.createImageBitmap = () => new Promise(resolve => captures.push(resolve));
  t.after(() => { delete globalThis.document; delete globalThis.createImageBitmap; });
  const session = readFrames(video, { postMessage: d => posted.push(d) }, {
    onHands: d => hands.push(d.time), onMotion: t => motion.push(t),
  });
  const start = performance.now() - 180;
  return {
    session, posted, motion, hands, captures, start,
    decode() { decoded++; },
    get cancelled() { return cancelled; },
    frame(ms, pos, id = ms) {
      decoded = id; x = pos;
      next(performance.now(), { captureTime: start + ms, presentedFrames: id });
    },
    async resolve() {
      const bitmap = { closed: false, close() { this.closed = true; } };
      captures.shift()(bitmap);
      await Promise.resolve();
      return bitmap;
    },
  };
}

test('the reader skips queued frames, preserves their motion, and never pairs a future spot with an earlier bitmap', async t => {
  const c = camera(t);
  c.frame(0, 10);
  c.frame(17, 90);
  await c.resolve();
  assert.deepEqual(c.posted[0].moved, []);
  c.frame(34, 175);
  c.frame(40, 175, 34); // same picture delivered twice
  assert.deepEqual(c.motion, [c.start, c.start + 17, c.start + 34]);
  assert.equal(c.captures.length, 0);
  c.session.receive({ time: c.start - 50 });
  assert.equal(c.captures.length, 0, 'an earlier session cannot free the worker');
  c.session.receive(c.posted[0]);
  await c.resolve();
  assert.equal(c.posted[1].time, c.start + 34);
  assert.deepEqual([...new Set(c.posted[1].moved.map(p => p.t))], [c.start + 17, c.start + 34]);
  c.session.receive(c.posted[1]);
  c.frame(51, 85);
  await c.resolve();
  assert.equal(c.posted[2].time, c.start + 51, 'a fast reader can use consecutive 60 Hz frames during a swing');
  c.session.stop();
  c.session.receive(c.posted[2]);
  assert.deepEqual(c.hands, [c.start, c.start + 34]);
});

test('stopping the camera cancels its loop and closes a pending bitmap without posting it', async t => {
  const c = camera(t);
  c.frame(0, 10);
  c.session.stop();
  assert.equal(c.cancelled, 10);
  c.frame(40, 200);
  assert.equal((await c.resolve()).closed, true);
  assert.deepEqual(c.posted, []);
  assert.deepEqual(c.motion, [c.start]);
});

test('if the video advances before the callback, the next bitmap waits for the new timestamp', async t => {
  const c = camera(t);
  c.frame(0, 10);
  await c.resolve();
  c.frame(33, 100);
  c.decode();
  c.session.receive(c.posted[0]);
  assert.equal(c.captures.length, 0);
  c.frame(66, 175);
  await c.resolve();
  assert.equal(c.posted[1].time, c.start + 66);
  c.session.stop();
});
