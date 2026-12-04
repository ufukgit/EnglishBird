// İnsan sesi: sahte Worker /api/tts → <audio> ile çalınır, cihazda saklanır, hata olursa iPhone sesine düşer.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-tts.cjs
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
const LISTEN = require('../content/listening.json');

function wav(sec = 0.3) {
  const n = Math.round(8000 * sec);
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  b.fill(128, 44);
  return b;
}

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => {
    window.__spoken = []; window.__played = 0;
    window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 15); };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (this.src.startsWith('blob:')) window.__played++; return play.call(this); };
  });
  const tts = []; let down = false;
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-tts-source' };
    if (url.pathname === '/api/tts') {
      const body = req.postDataJSON(); tts.push(body);
      if (down) return route.fulfill({ status: 503, headers: { ...h, 'content-type': 'application/json' }, body: '{"error":"tts unavailable"}' });
      return route.fulfill({ status: 200, headers: { ...h, 'content-type': 'audio/wav', 'x-tts-source': 'aura' }, body: wav() });
    }
    return route.fulfill({ status: 200, headers: { ...h, 'content-type': 'application/json' }, body: 'null' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const state = () => p.evaluate(() => ({ spoken: window.__spoken.length, played: window.__played }));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };

  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret');
  await p.waitForTimeout(300);

  // 1) Sesi dene → insan sesi
  await p.getByRole('button', { name: '▶ Sesi dene' }).click(); await p.waitForTimeout(1200);
  let s = await state();
  console.log('try human:', tts.map((t) => t.voice).join(','), s);
  if (tts.length !== 1 || tts[0].voice !== 'asteria' || tts[0].lite !== true || s.played !== 1 || s.spoken !== 0) fail('human try');

  // 2) Aynı cümle ikinci kez → cihaz önbelleğinden (istek yok)
  await p.getByRole('button', { name: '▶ Sesi dene' }).click(); await p.waitForTimeout(1000);
  s = await state();
  console.log('cached:', tts.length, s);
  if (tts.length !== 1 || s.played !== 2) fail('cache');

  // 3) iPhone sesi seçilince Worker'a gidilmez
  await p.getByRole('button', { name: 'iPhone sesi' }).click(); await p.waitForTimeout(200);
  await p.getByRole('button', { name: '▶ Sesi dene' }).click(); await p.waitForTimeout(2200);
  s = await state();
  console.log('device:', tts.length, s);
  if (tts.length !== 1 || s.spoken !== 1) fail('device mode');
  await p.getByRole('button', { name: /İnsan sesi/ }).click(); await p.waitForTimeout(200);

  // 4) Dinleme: satırlar insan sesiyle, konuşmacı başına farklı ses
  await p.goto('http://localhost:4173/#/listen'); await p.waitForTimeout(800);
  await p.reload(); await p.waitForTimeout(800); // ayarlar App açılışında da okunur
  const title = await p.locator('.listen-title').textContent();
  const item = LISTEN.find((x) => x.title === title);
  const human = item.lines; // tarayıcıda Premium Avustralya/Hint sesi yok → hepsi insan sesi
  const before = (await state()).played;
  await p.getByRole('button', { name: 'Dinle', exact: true }).click();
  await p.waitForSelector('.q-card', { timeout: 30000 });
  s = await state();
  const lineReqs = tts.slice(1);
  console.log(lineReqs.map((t) => '  ' + t.voice + ': ' + t.text).join('\n'));
  console.log('listen:', title, item.lines.length, 'lines,', human.length, 'human; requests', lineReqs.length, 'lite', [...new Set(lineReqs.map((t) => t.lite))].join(','), s);
  if (lineReqs.length !== human.length || s.played - before !== human.length || s.spoken !== item.lines.length - human.length) fail('listen human');
  const speakers = new Set(item.lines.map((l) => l.s)).size;
  if (human.length && speakers > 1 && new Set(lineReqs.map((t) => t.voice)).size < 2) fail('speaker voices');

  // 5) Worker hata verirse iPhone sesine düşer
  down = true;
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(1).fill('secret2'); await p.waitForTimeout(300); // ayar kaydı bekleme süresini sıfırlar
  await p.evaluate(() => caches.delete('eb-tts-v1'));
  const sp0 = (await state()).spoken;
  await p.getByRole('button', { name: '▶ Sesi dene' }).click(); await p.waitForTimeout(2500);
  s = await state();
  if (s.spoken !== sp0 + 1) fail('fallback');
  console.log('fallback:', s);
  // Kısa süre Worker'a tekrar sorulmaz
  const n = tts.length;
  await p.getByRole('button', { name: '▶ Sesi dene' }).click(); await p.waitForTimeout(2200);
  if (tts.length !== n || (await state()).spoken !== s.spoken + 1) fail('backoff');

  console.log('errors:', errs);
  if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
