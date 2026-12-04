// Telaffuz kampı: kayıtlı θ ve w/v sorunları → ilk grup θ, kendi kelimelerin başta; ipucu + karşılaştırmalı dinleme;
// 8 alıştırma (sorunlu → tekrar dene → temiz), özet, kayıt; doğru söylenen kelimenin sorun sayacı azalır.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-camp.cjs
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, permissions: ['microphone'] });
  await ctx.addInitScript(() => { window.__spoken = []; window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 15); }; });
  let say = ''; let bad = 1; let pronCalls = 0;
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: say, noSpeech: 0.01, words: [] }) });
    if (url.pathname === '/api/pronounce') {
      pronCalls++;
      const body = bad-- > 0
        ? { score: 55, problems: [{ word: say, heard: 'tot', correct: 'θɔːt', ipa: '/θɔːt/', tipTr: 'Dil dişlerin arasında.' }], missing: [], extra: [], summaryTr: '' }
        : { score: 92, problems: [], missing: [], extra: [], summaryTr: 'Temiz.' };
      return route.fulfill({ status: 200, headers: { ...h, 'x-provider': 'gemini-lite' }, body: JSON.stringify(body) });
    }
    if (url.pathname === '/api/tts') return route.fulfill({ status: 503, headers: h, body: '{}' });
    return route.fulfill({ status: 200, headers: h, body: req.method() === 'GET' ? 'null' : '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const meta = (k) => p.evaluate((k) => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get(k); t.onsuccess = () => r(t.result); }; }), k);
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  const at = new Date().toISOString();
  await p.evaluate((at) => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const tx = q.result.transaction(['meta'], 'readwrite'); tx.objectStore('meta').put({ thought: { count: 3, heard: 'tot', correct: 'θɔːt', ipa: '/θɔːt/', at }, three: { count: 2, heard: 'tree', correct: '', ipa: '/θriː/', at }, west: { count: 1, heard: 'vest', correct: '', ipa: '/west/', at } }, 'pronIssues'); tx.oncomplete = r; }; }), at);

  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  if (await p.getByRole('button', { name: /Daha fazla/ }).count()) await p.getByRole('button', { name: /Daha fazla/ }).click();
  await p.locator('.camp-btn').click(); await p.waitForSelector('.camp-item');
  const list = await p.locator('.camp-item').allInnerTexts();
  console.log('groups:', list.map((x) => x.replace(/\n+/g, ' ')).join(' || '));
  if (!/think/.test(list[0]) || !/thought, three/.test(list[0]) || !/5×/.test(list[0]) || !/west/.test(list[1])) fail('group order');
  await p.locator('.camp').screenshot({ path: require('os').tmpdir() + '/camp-list.png' });
  await p.locator('.camp-item').first().click(); await p.waitForTimeout(200);
  console.log('tip:', (await p.locator('.camp-tip').textContent()).slice(0, 60));
  await p.getByRole('button', { name: 'think' }).click(); await p.waitForTimeout(1200); await p.getByRole('button', { name: 'sink' }).click(); await p.waitForTimeout(1200);
  const sp = await p.evaluate(() => window.__spoken.slice(-2));
  await p.waitForTimeout(1500); const sp2 = await p.evaluate(() => window.__spoken.slice()); if (!sp2.includes('think') || !sp2.includes('sink')) fail('pair listen ' + sp2);
  await p.getByRole('button', { name: 'Başla' }).click(); await p.waitForTimeout(200);
  const press = async () => { const t = p.locator('.talk-btn').first(); const box = await t.boundingBox(); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(800); await p.mouse.up(); await p.waitForSelector('.feedback', { timeout: 10000 }); };
  const targets = [];
  for (let k = 0; k < 8; k++) {
    const t = (await p.locator('.camp-target').textContent()).trim(); targets.push(t);
    say = t;
    await press();
    const fb = await p.locator('.feedback').textContent();
    if (k === 0) {
      console.log('first attempt:', fb.replace(/\s+/g, ' '), '|', await p.locator('.pron-item').textContent());
      if (!/Bir daha/.test(fb)) fail('problem shown');
      await p.locator('.step').screenshot({ path: require('os').tmpdir() + '/camp-bad.png' });
      await p.getByRole('button', { name: 'Tekrar dene' }).click();
      await press();
      if (!/Temiz/.test(await p.locator('.feedback').textContent())) fail('retry ok');
    }
    await p.getByRole('button', { name: 'Sonraki' }).click(); await p.waitForTimeout(150);
  }
  console.log('targets:', targets.join(' | '));
  if (targets[0] !== 'thought' || targets[1] !== 'three' || !targets[7].includes(' ')) fail('items');
  const sum = await p.locator('.camp').innerText();
  console.log('summary:', sum.replace(/\n+/g, ' | ').slice(0, 200));
  if (!/8\/8 temiz/.test(sum)) fail('summary');
  await p.waitForTimeout(300);
  const camp = await meta('pronCamp'); const pi = await meta('pronIssues');
  console.log('camp:', JSON.stringify(camp), '| issues:', JSON.stringify(Object.fromEntries(Object.entries(pi).map(([k, v]) => [k, v.count]))), '| pron calls', pronCalls);
  // thought: 3 +1 (ilk denemedeki sorun) −1 (temiz) = 3; three: 2 −1 = 1
  if (camp?.[0]?.sound !== 'th' || camp[0].ok !== 8 || pi.thought.count !== 3 || pi.three.count !== 1) fail('saved');
  await p.getByRole('button', { name: 'Başka ses' }).click(); await p.waitForTimeout(400);
  console.log('back to list:', await p.locator('.camp-item').count());
  console.log('page errors:', errs);
  if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
