// Haftalık rapor → Akıcılık: geçmiş haftaların kayıtlarıyla bu hafta/geçen hafta ve 8 haftalık hız grafiği.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-fluency.cjs
const { chromium, devices } = require('playwright');
const SHOT = require('os').tmpdir() + '/fl-';
const day = (n) => new Date(Date.now() - 6 * 3600000 - n * 86400000).toISOString().slice(0, 10);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  // 6 hafta: hız 70 → 95, yardım azalıyor
  const recs = [];
  for (let k = 5; k >= 0; k--) for (let j = 0; j < 2; j++) {
    const wpm = 70 + (5 - k) * 5; const words = 60;
    recs.push({ at: '', day: day(k * 7 + j), source: 'chat', turns: 10, words, spanMs: Math.round((words / wpm) * 60000), rateWords: words, pauses: k, pauseWords: words, fillers: 0, helpTurns: Math.max(0, k - 1), longest: 12 });
  }
  await p.evaluate((recs) => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const tx = q.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put(recs, 'fluency'); tx.oncomplete = r; }; }), recs);
  await p.goto('http://localhost:4173/#/week'); await p.waitForTimeout(800);
  const card = p.locator('.fluency-card');
  await card.scrollIntoViewIfNeeded();
  const txt = await card.textContent();
  const bars = await p.locator('.fl-bar').evaluateAll((els) => els.map((e) => e.style.height || '0'));
  await p.locator('.fl-col').nth(7).click(); await p.waitForTimeout(100);
  const tip = await p.locator('.fl-tip').textContent();
  await card.screenshot({ path: SHOT + 'card.png' });
  console.log(txt.slice(0, 160)); console.log('bars:', bars.join(' '), '| tip:', tip);
  const ok = /Hız95 kelime\/dk ▲ geçen hafta 90/.test(txt) && bars.filter((h) => !/^0(px)?$/.test(h)).length === 6 && /95 kelime\/dk · 2 konuşma/.test(tip) && !errs.length;
  console.log('errors:', errs); console.log(ok ? 'OK' : 'FAILED'); if (!ok) process.exitCode = 1;
  await b.close();
})();
