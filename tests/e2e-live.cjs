// Canlı yazı: Whisper modunda basılı tutarken ara sonuçlar görünmeli, bırakınca asıl sonuç gelmeli.
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  await ctx.addInitScript(() => { window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 10); });
  let n = 0;
  await ctx.route(W + '/**', async (route) => {
    const url = new URL(route.request().url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') {
      n++;
      const words = ['Is', 'it', 'okay', 'if', 'I', 'sit', 'here', 'please'];
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: words.slice(0, Math.min(words.length, n * 2)).join(' '), noSpeech: 0.01 }) });
    }
    if (url.pathname === '/api/chat') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { content: '{"items":{}}' } }] }) });
    return route.fulfill({ status: 200, headers: h, body: 'null' });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W); await p.locator('.field input').nth(1).fill('s'); await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Hızlı/ }).click(); await p.waitForTimeout(1500);
  // ilk konuşma adımına kadar ilerle
  for (let i = 0; i < 20 && !(await p.locator('.talk-btn').count()); i++) {
    const opts = p.locator('.opt:not([disabled])'); if (await opts.count() && !(await p.locator('.pattern-card').count())) await opts.first().click();
    const dev = p.getByRole('button', { name: 'Devam' }); if (await dev.count()) await dev.click();
    await p.waitForTimeout(300);
  }
  const t = p.locator('.talk-btn').first(); const box = await t.boundingBox();
  await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down();
  const seen = [];
  for (let i = 0; i < 12; i++) { await p.waitForTimeout(500); const txt = await p.locator('.interim').first().textContent().catch(() => ''); if (seen[seen.length - 1] !== txt) seen.push(txt); }
  await p.screenshot({ path: require('os').tmpdir() + '/live.png' });
  await p.mouse.up(); await p.waitForTimeout(2500); await p.screenshot({ path: require('os').tmpdir() + '/live-after.png' });
  console.log('while holding:', seen.join(' | '));
  console.log('after release:', (await p.locator('.step').first().textContent().catch(() => '')).slice(0, 160));
  console.log('transcribe calls:', n, 'errors:', errs);
  await b.close();
})();
