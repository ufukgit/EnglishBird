// Anlat bakalım: dinleme metninden sonra 🗣 → kısa anlatım "biraz daha" der → uzun anlatım → noktalar, takıldığın yer,
// düzeltmeler (hata kartı), doğal hali; akıcılık kaydı ve geçmiş. Sahte Worker + sahte mikrofon.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-retell.cjs
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, permissions: ['microphone'] });
  await ctx.addInitScript(() => { window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 15); });
  const says = [
    { text: 'A woman buy bread.', words: [] },
    { text: 'So a woman go to the bakery and she want to buy some bread but the bakery is closed so she go home', words: 'So a woman go to the bakery and she want to buy some bread but the bakery is closed so she go home'.split(' ').map((w, i) => ({ word: w, start: i * 0.4 + (i >= 12 ? 2.5 : 0), end: i * 0.4 + 0.3 + (i >= 12 ? 2.5 : 0) })) },
  ];
  let tn = 0; let prompt = '';
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ...says[Math.min(tn++, 1)], noSpeech: 0.01 }) });
    if (url.pathname === '/api/chat') {
      const body = req.postDataJSON(); prompt = body.messages[0].content;
      const content = JSON.stringify({ points: [{ tr: 'Kadın ekmek almaya gidiyor', covered: true }, { tr: 'Fırın kapalı', covered: true }, { tr: 'Yan sokaktaki markete gidiyor', covered: false }], stuckTr: '"but" sonrası duraksadın: "closed" kelimesini arıyordun.', corrections: [{ quote: 'she want to buy', better: 'she wants to buy', whyTr: 'He/she/it ile fiile -s gelir.', kind: 'grammar' }, { quote: 'so she go home', better: 'so she went home', whyTr: 'Geçmişi anlatırken geçmiş zaman.', kind: 'grammar' }], natural: 'A woman went to the bakery to buy some bread, but it was closed, so she tried the shop around the corner.' });
      return route.fulfill({ status: 200, headers: { ...h, 'x-provider': 'gemini' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    if (url.pathname === '/api/tts') return route.fulfill({ status: 503, headers: h, body: '{}' });
    return route.fulfill({ status: 200, headers: h, body: req.method() === 'GET' ? 'null' : '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  await p.getByRole('button', { name: /^Dinle/ }).click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'Dinle', exact: true }).click();
  await p.waitForSelector('.q-card', { timeout: 15000 });
  const cards = await p.locator('.q-card').count();
  for (let q = 0; q < cards; q++) {
    for (let t = 0; t < 8; t++) {
      await p.waitForSelector('.speakers', { state: 'detached', timeout: 20000 });
      const card = p.locator('.q-card').nth(q);
      if (await card.locator('.opt.right').count()) break;
      if (!(await card.locator('.opt:not([disabled])').count())) { await p.getByRole('button', { name: /Bir daha dinle/ }).click(); await p.waitForTimeout(300); continue; }
      await card.locator('.opt:not([disabled])').first().click(); await p.waitForTimeout(150);
    }
  }
  await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(300);
  await p.locator('.write-box').fill('something'); await p.getByRole('button', { name: 'Kontrol et' }).click(); await p.waitForTimeout(200);
  await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(300);

  await p.getByRole('button', { name: /Anlat bakalım/ }).click(); await p.waitForTimeout(300);
  const press = async () => { await p.locator('.talk-btn').click(); await p.waitForTimeout(900); await p.locator('.talk-btn').click(); await p.waitForTimeout(1200); };
  await press();
  const bubble1 = await p.locator('.retell').textContent();
  console.log('short:', /Biraz daha/.test(bubble1));
  if (!/Biraz daha/.test(bubble1)) fail('short retell hint');
  await press();
  await p.waitForSelector('.retell-points', { timeout: 10000 });
  const text = (await p.locator('.retell').innerText()).replace(/\n+/g, ' | ');
  console.log('result:', text.slice(0, 400));
  await p.locator('.retell').screenshot({ path: require('os').tmpdir() + '/retell.png' });
  if (!/2\/3 nokta/.test(text) || !/closed/.test(text) || !/she wants to buy/.test(text) || !/Daha doğal/.test(text) || !/2 düzeltme/.test(text)) fail('result view');
  if (!/\[pause 3s\]/.test(prompt) || !/LIS-|:/.test(prompt)) fail('prompt pause marks: ' + prompt.slice(-300));
  const db = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const tx = q.result.transaction(['items', 'meta']); const out = {}; tx.objectStore('items').getAll().onsuccess = (e) => (out.items = e.target.result.filter((x) => x.type === 'error').map((x) => x.id)); tx.objectStore('meta').get('retells').onsuccess = (e) => (out.retells = e.target.result); tx.objectStore('meta').get('fluency').onsuccess = (e) => (out.fl = e.target.result); tx.oncomplete = () => r(out); }; }));
  console.log('errors:', db.items.join(','), '| retells:', JSON.stringify(db.retells), '| fluency:', JSON.stringify(db.fl?.map((f) => [f.source, f.words, f.pauses])));
  if (db.items.length !== 2 || db.retells?.[0]?.covered !== 2 || db.fl?.[0]?.source !== 'retell' || db.fl[0].pauses !== 1) fail('saved data');
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(300);
  if (!(await p.locator('.t-line').count())) fail('back to transcript');
  console.log('page errors:', errs);
  if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
