// Bulut yedeği: buluta yedekle → yedek listesi → eski bir günlük kopyayı seçip geri yükle.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-backup.cjs
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  let saved = null; const store = {};
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/backup' && req.method() === 'PUT') {
      saved = JSON.parse(req.postData());
      const old = { ...saved, meta: { ...saved.meta, dayCount: 42 } };
      store['backup:2026-12-01'] = old; store.backup = saved;
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true }) });
    }
    if (url.pathname === '/api/backups') return route.fulfill({ status: 200, headers: h, body: JSON.stringify([
      { key: 'backup', at: '2026-12-04T15:00:00Z', items: saved.items.length, sessions: 0, bytes: 1 },
      { key: 'backup:2026-12-01', at: '2026-12-01T19:00:00Z', items: 321, sessions: 4, bytes: 1 },
    ]) });
    if (url.pathname === '/api/backup') return route.fulfill({ status: 200, headers: h, body: JSON.stringify(store[url.searchParams.get('key') ?? 'backup'] ?? null) });
    return route.fulfill({ status: 200, headers: h, body: 'null' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => { console.log('confirm:', d.message()); d.accept(); });
  const meta = (k) => p.evaluate((k) => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get(k); t.onsuccess = () => r(t.result); }; }), k);
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Buluta yedekle' }).click(); await p.waitForTimeout(500);
  console.log('backup msg:', await p.locator('.card').filter({ hasText: 'yedek' }).first().textContent());
  console.log('dayCount before:', await meta('dayCount'));
  await p.getByRole('button', { name: 'Buluttan geri yükle' }).click(); await p.waitForTimeout(500);
  const labels = await p.locator('.backup-list .chip').allTextContents();
  console.log('list:', labels.join(' / '));
  await p.locator('.backup-list .chip', { hasText: 'günlük' }).click();
  await p.waitForTimeout(2000);
  const dc = await meta('dayCount'); const st = await meta('settings');
  console.log('dayCount after:', dc, '| worker kept:', st.workerUrl === W);
  const ok = labels.length === 2 && /321 öğe · günlük/.test(labels[1]) && dc === 42 && st.workerUrl === W && !errs.length;
  console.log('errors:', errs); console.log(ok ? 'OK' : 'FAILED'); if (!ok) process.exitCode = 1;
  await b.close();
})();
