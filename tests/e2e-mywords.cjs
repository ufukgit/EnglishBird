// Kendi kelimelerim: vadesi gelen kelime kartı "Tekrar → Vadesi gelenler" turunda çıkar; Kütüphanede listelenir ve silinir.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-mywords.cjs
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  await p.evaluate(() => new Promise((r) => {
    const y = new Date(Date.now() - 2 * 86400000).toISOString();
    const q = indexedDB.open('englishbird');
    q.onsuccess = () => {
      const tx = q.result.transaction('items', 'readwrite');
      tx.objectStore('items').put({ id: 'voc-hit-the-spot', type: 'error', rung: 0, introducedOn: y.slice(0, 10), lastSeen: y.slice(0, 10), spontaneousUses: 0, attempts: [],
        error: { quote: 'tam ilaç gibi gelmek', better: 'hit the spot', whyTr: 'A bowl of soup really hits the spot.', kind: 'vocab', tag: 'vocab' },
        card: { due: y, stability: 1, difficulty: 5, elapsed_days: 1, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 1, last_review: y } });
      tx.oncomplete = r;
    };
  }));
  await p.goto('http://localhost:4173/#/review'); await p.waitForTimeout(600);
  const dueBtn = p.locator('.review-opt').first();
  console.log('due option:', (await dueBtn.textContent()).replace(/\s+/g, ' '), '| enabled', await dueBtn.isEnabled());
  await dueBtn.click();
  await p.waitForSelector('.vocab-card', { timeout: 10000 });
  const before = await p.locator('.vocab-card').textContent();
  await p.getByRole('button', { name: /Hatırlamıyorum/ }).click(); await p.waitForTimeout(200);
  const after = await p.locator('.vocab-card').textContent();
  console.log('card:', before, '→', after);
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /Kendi kelimelerim \(1\)/ }).click();
  const row = await p.locator('.my-words .vocab-row').textContent();
  await p.locator('.my-words [aria-label="Sil"]').click(); await p.waitForTimeout(300);
  const gone = !(await p.locator('.my-words').count());
  console.log('library row:', row, '| deleted:', gone);
  const ok = /tam ilaç/.test(before) && !/hit the spot/.test(before) && /hit the spot/.test(after) && /hits the spot/.test(after) && /hit the spot/.test(row) && gone && !errs.length;
  console.log('errors:', errs); console.log(ok ? 'OK' : 'FAILED'); if (!ok) process.exitCode = 1;
  await b.close();
})();
