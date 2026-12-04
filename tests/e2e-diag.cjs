// Teşhis sayfası: önceden kayıtlı hata + sahte Worker ile testler (eksik anahtar, yapay zekâ, ses, yedek).
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-diag.cjs
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route(W + '/**', async (route) => {
    const url = new URL(route.request().url());
    const h = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-provider, x-tts-source, x-fallback, x-quota-left', 'content-type': 'application/json' };
    if (url.pathname === '/api/health') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true, keys: { groq: true, gemini: false, openrouter: true }, models: {}, tts: { usedToday: 120, budget: 5000 }, push: false }) });
    if (url.pathname === '/api/chat') return route.fulfill({ status: 200, headers: { ...h, 'x-provider': 'groq', 'x-fallback': 'gemini-flash-latest:429', 'x-quota-left': '812' }, body: JSON.stringify({ text: '{"ok":true}' }) });
    if (url.pathname === '/api/tts') return route.fulfill({ status: 200, headers: { ...h, 'content-type': 'audio/mpeg', 'x-tts-source': 'aura' }, body: Buffer.alloc(4000, 1) });
    if (url.pathname === '/api/backups') return route.fulfill({ status: 200, headers: h, body: JSON.stringify([{ key: 'backup', at: '2026-12-04T15:00:00Z', items: 412, sessions: 9, bytes: 1 }]) });
    return route.fulfill({ status: 200, headers: h, body: 'null' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.evaluate(() => localStorage.setItem('eb-diag', JSON.stringify([{ at: '2026-12-04T10:00:00Z', area: 'kesit', msg: 'Gemini kota doldu', detail: '429' }])));
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  await p.getByRole('button', { name: /Teşhis/ }).click(); await p.waitForTimeout(600);
  const info = await p.locator('.diag-info').textContent();
  const logTxt = await p.locator('.diag-log').textContent();
  console.log('info:', info); console.log('log:', logTxt);
  await p.getByRole('button', { name: 'Testleri çalıştır' }).click();
  await p.getByRole('button', { name: 'Testleri çalıştır' }).waitFor({ timeout: 15000 });
  const checks = await p.locator('.diag-checks li').allTextContents();
  console.log(checks.join('\n'));
  const quota = await p.locator('.quota').textContent();
  console.log('quota:', quota);
  await p.locator('.quota').screenshot({ path: require('os').tmpdir() + '/diag-quota.png' });
  const ok = /fake-worker\.test/.test(info) && /Gemini kota doldu/.test(logTxt) && checks.length === 6 &&
    /✗ Anahtarlar.*GEMINI_API_KEY/.test(checks[1]) && /✓ Yapay zekâ.*groq/.test(checks[3]) && /✓ İnsan sesi.*aura/.test(checks[4]) && /✓ Bulut yedeği.*412 öğe/.test(checks[5]) && /Groq \(sohbet\)1 istek.*kalan 812/.test(quota) && /Gemini Flash \(analiz, kesit\)0 istek.*Kota doldu/.test(quota) && /İnsan sesi.*120 \/ 5 bin karakter/.test(quota) && !errs.length;
  console.log('errors:', errs); console.log(ok ? 'OK' : 'FAILED'); if (!ok) process.exitCode = 1;
  await b.close();
})();
