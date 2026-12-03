// Eksik kelime ve telaffuz geri bildirimi: "Türkçeden söyle" adımında bir kelimesi eksik cevap + sahte Gemini telaffuz hatası.
const { chromium, devices } = require('playwright');
const path = require('path');
const words = require(path.join(__dirname, '..', 'content', 'words.json'));
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  await ctx.addInitScript(() => { window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 10); });
  let say = 'hello'; let pronCalls = 0; let pronType = '';
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: say, noSpeech: 0.01 }) });
    if (url.pathname === '/api/pronounce') {
      pronCalls++; pronType = (req.postData() || '').includes('audio/wav') ? 'wav' : 'other';
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ score: 72, problems: [{ word: 'dessert', heard: 'dezırt', correct: 'dı-ZÖRT', ipa: '/dɪˈzɜːrt/', tipTr: 'Vurgu ikinci hecede.' }], missing: ['too'], extra: [], summaryTr: 'Vurguya dikkat.' }) });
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
  const press = async () => { const t = p.locator('.talk-btn:not([disabled])').first(); const box = await t.boundingBox(); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up(); await p.waitForTimeout(1500); };
  for (let i = 0; i < 80; i++) {
    const bub = (await p.locator('.step .bubble').count()) ? await p.locator('.step .bubble').first().textContent() : '';
    if (bub === 'İngilizce söyle!' && !(await p.locator('.pill').count())) {
      const sit = await p.locator('.situation').first().textContent();
      const w = words.find((x) => x.sayIt.some((s) => s.tr === sit));
      const en = w ? w.sayIt.find((s) => s.tr === sit).en : 'I am full';
      // hedef kelime kalsın, başka bir kelime eksik olsun
      const toks = en.replace(/[.,!?]/g, '').split(' ');
      const drop = toks.findIndex((t) => !w || !w.text.toLowerCase().split(' ').includes(t.toLowerCase()));
      say = toks.filter((_, k) => k !== drop).join(' ');
      console.log('target:', en, '| said:', say);
      await press();
      await p.waitForTimeout(1500);
      console.log('title:', await p.locator('.feedback .title').first().textContent());
      console.log('sentence check:', await p.locator('.sent-check').textContent().catch(() => 'NONE'));
      console.log('pron box:', await p.locator('.pron').first().textContent().catch(() => 'NONE'));
      await p.screenshot({ path: require('os').tmpdir() + '/pron.png', fullPage: true });
      break;
    }
    if (await p.locator('.talk-btn:not([disabled])').count()) { say = words.map((x) => x.text).join(' '); await press(); }
    const opts = p.locator('.opt:not([disabled])'); if (await opts.count() && !(await p.locator('.pattern-card').count())) await opts.first().click();
    const dev = p.getByRole('button', { name: 'Devam' }); if (await dev.count()) await dev.click();
    await p.waitForTimeout(250);
  }
  console.log('pron calls:', pronCalls, 'sent as:', pronType, 'errors:', errs);
  await b.close();
})();
