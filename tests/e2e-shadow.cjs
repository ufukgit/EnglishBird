// Taklit: sahte mikrofon tekdüze bir "ses" verir (130 Hz testere dalgası, hece hece açılıp kapanır).
// Her cümlede kelime farkı + tonlama grafiği + çipler görünmeli; 5 cümle sonunda özet; raporda "tekdüze ses" zayıflığı.
const { chromium, devices } = require('playwright');
const SHOT = require('os').tmpdir() + '/sh-';
const W = 'https://fake-worker.test';

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  await ctx.addInitScript(() => {
    window.__spoken = [];
    window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 300); };
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = new AudioContext();
      void ac.resume();
      const osc = ac.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 130;
      const g = ac.createGain(); g.gain.value = 0.25;
      const lfo = ac.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 3.3;
      const lg = ac.createGain(); lg.gain.value = 0.25; lfo.connect(lg); lg.connect(g.gain);
      const dest = ac.createMediaStreamDestination(); osc.connect(g); g.connect(dest);
      osc.start(); lfo.start();
      return dest.stream;
    };
  });
  let transcribes = 0;
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') {
      transcribes++;
      const text = await p.evaluate(() => window.__spoken.at(-1) || '');
      // ilk cümlede bir kelime eksik söyle
      const toks = text.split(/\s+/).filter((w, i) => !(transcribes === 1 && i === 1));
      const words = toks.map((w, i) => ({ word: ' ' + w, start: 0.1 + i * 0.3, end: 0.1 + i * 0.3 + 0.24 }));
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: toks.join(' '), words, noSpeech: 0.01 }) });
    }
    if (url.pathname === '/api/pronounce') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true, problems: [] }) });
    if (url.pathname === '/api/chat') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { content: '{}' } }] }) });
    if (url.pathname === '/api/backup' && req.method() === 'GET') return route.fulfill({ status: 200, headers: h, body: 'null' });
    return route.fulfill({ status: 200, headers: h, body: '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret');
  await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  await p.screenshot({ path: SHOT + 'home.png' });
  if (await p.getByRole('button', { name: /Daha fazla/ }).count()) await p.getByRole('button', { name: /Daha fazla/ }).click(); await p.getByRole('button', { name: /Taklit/ }).click(); await p.waitForTimeout(900);
  for (let i = 0; i < 5; i++) {
    const text = (await p.locator('.shadow-text').textContent()).trim();
    if (i === 0) await p.screenshot({ path: SHOT + 'listen.png' });
    const t = p.locator('.talk-btn').first();
    await t.waitFor();
    await p.waitForFunction(() => { const b = document.querySelector('.talk-btn'); return b && !b.disabled; });
    const box = await t.boundingBox();
    await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(2600); await p.mouse.up();
    await p.waitForSelector('.diff, .feedback, .card .you, .prosody-chart, .pchips', { timeout: 15000 });
    await p.waitForSelector('.pchips', { timeout: 15000 }).catch(() => null);
    const chips = (await p.locator('.pchip').allInnerTexts()).join(' | ');
    const tips = (await p.locator('.ptips li').allInnerTexts()).join(' / ');
    const curve = await p.locator('.pc-user').count();
    console.log(`#${i + 1} ${text}\n   chips: ${chips || '—'}  curve segs: ${curve}\n   tips: ${tips}`);
    if (i === 0) await p.screenshot({ path: SHOT + 'result.png', fullPage: true });
    if (!chips) throw new Error('tonlama çipleri yok');
    if (i === 1) { await p.getByRole('button', { name: 'Bir daha' }).click(); await p.waitForFunction(() => { const b = document.querySelector('.talk-btn'); return b && !b.disabled; }); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(2000); await p.mouse.up(); await p.waitForSelector('.pchips', { timeout: 15000 }); }
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(700);
  }
  await p.waitForSelector('.stats');
  console.log('summary:', (await p.locator('.stats').innerText()).replace(/\s+/g, ' '));
  await p.screenshot({ path: SHOT + 'summary.png' });
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(500);
  await p.goto('http://localhost:4173/#/report'); await p.waitForTimeout(900);
  const weak = await p.locator('.weak-card b').allTextContents();
  console.log('report weaknesses:', weak.join(' | '));
  if (!weak.some((w) => /tekdüze/i.test(w))) throw new Error('tekdüze ses zayıflığı raporda yok');
  console.log('transcribe calls:', transcribes, 'errors:', errs);
  await b.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
