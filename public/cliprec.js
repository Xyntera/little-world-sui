// Save clip: a 30s gameplay recording (MediaRecorder on the canvas) with an auto-director cycling
// cinematic shots. Client-side only: the clip never leaves the device unless the player shares it.
const SHOTS = [
  { yawRate: .45, pitch: .34, dist: 8.2 },   /* slow orbit */
  { yawRate: -.3, pitch: .16, dist: 5.4 },   /* low close chase */
  { yawRate: .25, pitch: .85, dist: 12.5 },  /* high crane */
  { yawRate: -.5, pitch: .42, dist: 7 },     /* reverse orbit */
  { yawRate: .15, pitch: .28, dist: 4.8 },   /* tight detail */
  { yawRate: .35, pitch: .62, dist: 14 },    /* wide pull-back */
];
const SHOT_MS = 5000;
export const CLIP_MS = 30000;

export function pickClipMime() {
  if (!window.MediaRecorder) return null;
  for (const m of ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'])
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* probe next */ }
  return null;
}
export function clipShotAt(ms) { return SHOTS[Math.floor(ms / SHOT_MS) % SHOTS.length]; } /* cycles, so 60s clips keep changing shots */

export function createClipRecorder({ canvas, cam, toast }) {
  let rec = null, chunks = [], mime = '', t0 = -1, raf = 0, saved = null, done = null, watchdog = 0, clipMs = CLIP_MS, style = 'cine';
  function restore() { if (saved) { cam.yaw = saved.yaw; cam.pitch = saved.pitch; cam.dist = saved.dist; saved = null; } }
  function direct(ts) {
    if (!rec) return;
    if (t0 < 0) t0 = ts; // rAF frame clock, not Date.now: wall-clock jumps (headless captures, sleep) must not cut the clip short
    const el = ts - t0;
    if (el >= clipMs) return stop();
    if (style === 'steady') { raf = requestAnimationFrame(direct); return; } /* steady: the camera stays where the player has it */
    const s = style === 'orbit' ? SHOTS[0] : clipShotAt(el);
    cam.yaw += s.yawRate / 60;
    cam.pitch += (s.pitch - cam.pitch) * .04;
    cam.dist += (s.dist - cam.dist) * .04;
    raf = requestAnimationFrame(direct);
  }
  async function finish() {
    const blob = new Blob(chunks, { type: mime }); chunks = [];
    const file = new File([blob], 'vagro-clip.' + (mime.includes('mp4') ? 'mp4' : 'webm'), { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Vagro gameplay clip' }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'canceled'; }
    }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'saved';
  }
  function stop() {
    if (!rec) return;
    cancelAnimationFrame(raf); clearTimeout(watchdog);
    const r = rec; rec = null; restore();
    r.onstop = async () => { const how = await finish(); if (done) done(how); };
    r.stop();
  }
  return {
    get recording() { return !!rec; },
    start(onDone, lenMs, clipStyle) {
      if (rec) return false;
      style = ['cine', 'orbit', 'steady'].includes(clipStyle) ? clipStyle : 'cine';
      clipMs = [15000, 30000, 60000].includes(lenMs) ? lenMs : CLIP_MS;
      mime = pickClipMime();
      if (!mime || !canvas.captureStream) { if (toast) toast('Clip recording is not supported on this browser', 'clip'); return false; }
      done = onDone; chunks = [];
      saved = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist };
      rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 5000000 });
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.start(500); t0 = -1;
      raf = requestAnimationFrame(direct);
      watchdog = setTimeout(stop, clipMs + 1000); // wall-clock backstop: rAF pauses on throttled tabs, the clip must still end on time
      return true;
    },
    stop,
  };
}
