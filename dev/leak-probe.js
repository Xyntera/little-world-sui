/* GPU leak probe (list item 17): run with `node dev/leak-probe.js` (needs puppeteer-core + chrome). hub0..hub3 counts of textures/buffers/VAOs must be identical after Hub > New York > Tokyo > Hub round trips. Not part of node --test (needs a browser). */
const { spawn } = require('child_process');
const pp = require('puppeteer-core');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const sp = spawn('node', ['server.js'], { cwd: '/home/sandbox/lw-fresh', env: { ...process.env, PORT: '4707', DATA_FILE: '/tmp/j-leakprobe.json' }, stdio: 'ignore' });
  await sleep(2500);
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => {
    window.__n = { tex: 0, buf: 0, fb: 0, rb: 0, vao: 0 };
    for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
      for (const [k, c, d] of [['tex','createTexture','deleteTexture'],['buf','createBuffer','deleteBuffer'],['fb','createFramebuffer','deleteFramebuffer'],['rb','createRenderbuffer','deleteRenderbuffer'],['vao','createVertexArray','deleteVertexArray']]) {
        const oc = C.prototype[c], od = C.prototype[d]; if (!oc) continue;
        C.prototype[c] = function (...a) { window.__n[k]++; return oc.apply(this, a); };
        C.prototype[d] = function (...a) { if (a[0]) window.__n[k]--; return od.apply(this, a); };
      }
    }
  });
  await p.goto('http://localhost:4707/play', { waitUntil: 'domcontentloaded' }); await sleep(1000);
  await p.evaluate(() => document.getElementById('intro-skip').click()); await sleep(300);
  await p.evaluate(() => document.getElementById('ob-adult').click()); await sleep(200);
  await p.type('#ob-name', 'LeakProbe'); await p.evaluate(() => document.getElementById('ob-join').click()); await sleep(9000);
  const n = () => p.evaluate(() => JSON.stringify(window.__n));
  console.log('hub0', await n());
  for (let i = 1; i <= 3; i++) {
    for (const c of ['newyork', 'tokyo', 'elysiumhub']) { await p.evaluate(c => window.__lk.loadCity(c), c); await sleep(4500); }
    console.log('hub' + i, await n());
  }
  await b.close(); sp.kill(); process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
