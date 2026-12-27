// Motion gets every camera frame. The reader works on one frame at a time and skips straight to the newest available picture.
import { createMotion, shrink } from './motion.js';

const W = 288, K = 3; // the motion picture is 96 pixels wide after averaging
const IDLE = 30, ACTIVE = 14, BURST = 220; // ms between readings at rest / in motion, and how long to keep up after a movement
export const PROBLEMS = { NotAllowedError: '鏡頭權限被拒絕。請在網址列旁允許鏡頭後再試，也可以先不用鏡頭玩。', NotFoundError: '找不到鏡頭，可以先不用鏡頭玩。', NotReadableError: '鏡頭正被其他程式使用，請關閉後再試。', Unsupported: '這個瀏覽器不支援鏡頭，可以先不用鏡頭玩。' };

/** One camera session. Keep the motion observations paired with the image they came from, including while the bitmap is being made. */
export function readFrames(video, worker, { onHands, onMotion }) {
  const small = document.createElement('canvas'), see = createMotion();
  small.width = W;
  const c = small.getContext('2d', { willReadFrequently: true });
  let live = true, callback, shot = -Infinity, sent = -Infinity, moving = -Infinity, busy = false, moved = [];
  const frameCount = () => video.getVideoPlaybackQuality?.().totalVideoFrames;
  let previousFrame, decoded;
  const next = () => video.requestVideoFrameCallback ? video.requestVideoFrameCallback(pump) : setTimeout(pump, 16);
  function pump(_, meta) {
    if (!live) return;
    callback = next();
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    // Polling on older browsers must not turn duplicate images into artificial pauses in the swing.
    const count = frameCount();
    const id = meta?.presentedFrames ?? (count || video.currentTime);
    if (id === previousFrame) return;
    previousFrame = id;
    const t = performance.now(), at = meta?.captureTime ?? meta?.presentationTime;
    const time = at > t - 300 && at <= t ? at : t;
    if (time <= shot) return;
    shot = time;
    decoded = count;
    const H = Math.round(W * video.videoHeight / video.videoWidth);
    if (small.height !== H) small.height = H;
    c.imageSmoothingQuality = 'medium';
    c.drawImage(video, 0, 0, W, H);
    const p = shrink(c.getImageData(0, 0, W, H).data, W, H, K), m = see(p.grey, p.w, p.h, p.tint);
    if (m.spots.length) {
      moving = shot;
      for (const q of m.spots) moved.push({ t: shot, x: q.x, y: q.y });
      if (moved.length > 90) moved.splice(0, moved.length - 90);
    }
    onMotion(shot, m, video.videoWidth, video.videoHeight);
    send();
  }
  async function send() {
    if (!live || busy || video.readyState < 2 || shot - sent < (shot - moving < BURST ? ACTIVE : IDLE)) return;
    busy = true;
    const time = sent = shot, path = moved;
    moved = [];
    let frame;
    try {
      frame = await createImageBitmap(video);
      if (!live) { frame.close(); return; }
      worker.postMessage({ type: 'frame', frame, time, moved: path }, [frame]);
    } catch {
      frame?.close();
      busy = false; // a track can momentarily have no frame while it changes size
    }
  }
  callback = next();
  return {
    receive(data) {
      if (!live || !busy || data.time !== sent) return;
      busy = false;
      // If the video advanced before its callback, wait for that callback so we have its motion and timestamp.
      if (shot > sent && decoded === frameCount()) send();
      onHands(data, performance.now());
    },
    stop() {
      live = false;
      if (video.requestVideoFrameCallback) video.cancelVideoFrameCallback?.(callback);
      else clearTimeout(callback);
    },
  };
}

export function createCamera(video, callbacks) {
  let worker, stream = null, session = null;
  const load = () => worker ||= new Promise((ok, fail) => {
    const w = new Worker(new URL('./reader.worker.js', import.meta.url), { type: 'module' });
    w.onerror = e => fail(new Error(e.message || '手部辨識載入失敗'));
    w.onmessage = ({ data }) => {
      if (data.type === 'ready') ok(w);
      else if (data.type === 'error') { w.terminate(); fail(new Error(data.message)); }
      else if (data.type === 'hands') session?.receive(data);
    };
    w.postMessage({ type: 'init', base: new URL(`${import.meta.env.BASE_URL}mediapipe`, location.href).href });
  });
  return {
    get on() { return !!stream; },
    async start(tell) {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Unsupported' });
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60, min: 24 }, facingMode: 'user' }, audio: false }).catch(e => { if (e.name !== 'OverconstrainedError') throw e; return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false }); });
        video.srcObject = stream;
        await video.play();
        tell('正在載入手部辨識…');
        const w = await load();
        w.postMessage({ type: 'clear' });
        session = readFrames(video, w, callbacks);
      } catch (e) { this.stop(); if (!PROBLEMS[e.name]) worker = null; throw new Error(PROBLEMS[e.name] || `手部辨識載入失敗：${e.message}`); }
    },
    /** The player is being shown where to hold the hand, or not any more. */
    aim(on) { worker?.then(w => w.postMessage({ type: 'aim', on }), () => {}); },
    /** The hand that plays is at (x, y) of the picture, 0…1, though it was not read there. */
    follow(time, x, y) { worker?.then(w => w.postMessage({ type: 'follow', time, x, y }), () => {}); },
    stop() {
      session?.stop();
      session = null;
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      video.srcObject = null;
    },
  };
}
