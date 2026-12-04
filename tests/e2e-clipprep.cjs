// Kesit ekleme (otomatik): zaman boş → videonun tamamı (süre oynatıcıdan), 10 dk'lık parçalar, bir parçada
// altyazı yedeği; "şu an" düğmeleri; dk.sn yazımı; hata → sebep + ayrıntı, elle transkripte zorlamadan tekrar dene.
const { chromium, devices } = require('playwright');
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route(/youtube|ytimg|googlevideo/, (r) => r.abort());
  await ctx.addInitScript(() => {
    class Player {
      constructor(el, o) { this.o = o; this.t = o.playerVars.start || 0; el.className = 'fake-yt'; window.__vars = o.playerVars; setTimeout(() => o.events.onReady && o.events.onReady({}), 50); }
      playVideo() {} pauseVideo() {} seekTo(s) { this.t = s; } setPlaybackRate() {}
      getCurrentTime() { return window.__now ?? this.t; } getDuration() { return 1500; } getPlayerState() { return 2; } destroy() {}
    }
    window.YT = { Player };
  });
  const reqs = []; let mode = 'ok';
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/clip') {
      const { start, end } = req.postDataJSON(); reqs.push([start, end]);
      if (mode === 'fail') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: false, reason: 'Gemini ücretsiz kotası doldu (dakikalık ya da günlük).', details: ['flash: 429 RESOURCE_EXHAUSTED'], captions: [] }) });
      if (start === 600) return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: false, reason: 'x', captions: [{ t: 700, text: 'this came from youtube captions' }, { t: 705, text: 'and so did this line' }] }) });
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true, title: 'Sahne ' + start, cefr: 'B1', task: 't', lines: [{ t: start + 1, s: 'A', text: 'Where were you last night, I was so worried' }, { t: start + 4, s: 'B', text: 'I told you I was working late' }], questions: [{ q: 'Soru ' + start, options: ['a', 'b', 'c'] }], dictation: 0, vocab: { worried: 'endişeli' } }) });
    }
    if (url.pathname === '/api/chat') return route.fulfill({ status: 500, headers: h, body: '{}' });
    return route.fulfill({ status: 200, headers: h, body: req.method() === 'GET' ? 'null' : '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/#/clips'); await p.waitForTimeout(800);
  await p.getByRole('button', { name: /Sahne ekle/ }).click();
  await p.locator('.clip-form input').first().fill('https://youtu.be/abcdefghijk?si=xyz');
  await p.waitForSelector('.fake-yt');
  await p.waitForTimeout(600);
  const info = await p.locator('.clip-form p.muted').first().textContent();
  console.log('whole:', info, '| transcript box:', await p.locator('.clip-transcript-box').count(), '| inputmode', await p.locator('.clip-times input').first().getAttribute('inputmode'));
  if (!/0:00 – 25:00 · videonun tamamı/.test(info)) fail('whole video default');
  await p.screenshot({ path: require('os').tmpdir() + '/cp-form.png', fullPage: true });

  // "şu an" ve dk.sn
  await p.evaluate(() => (window.__now = 83.4));
  await p.getByRole('button', { name: /Buradan başla/ }).click();
  await p.locator('.clip-times input').nth(1).fill('2.05');
  const info2 = await p.locator('.clip-form p.muted').first().textContent();
  console.log('range:', await p.locator('.clip-times input').first().inputValue(), info2);
  if (!/1:23 – 2:05 · 0:42/.test(info2)) fail('mark + decimal');
  await p.locator('.clip-times input').nth(0).fill('');
  await p.locator('.clip-times input').nth(1).fill('');

  // Hata: sebep + ayrıntı, transkript alanı açılmaz, düğme "Tekrar dene"
  mode = 'fail';
  await p.getByRole('button', { name: 'Hazırla' }).click();
  await p.waitForSelector('.clip-err');
  console.log('error:', await p.locator('.clip-err .bad').textContent(), '| boxes', await p.locator('.clip-transcript-box').count());
  if (await p.locator('.clip-transcript-box').count()) fail('manual forced');
  if (!(await p.getByRole('button', { name: 'Tekrar dene' }).count())) fail('retry button');
  await p.screenshot({ path: require('os').tmpdir() + '/cp-error.png', fullPage: true });

  // Tekrar: 3 parça (0–600, 600–1200, 1200–1500), ortadaki altyazıdan
  mode = 'ok'; reqs.length = 0;
  await p.getByRole('button', { name: 'Tekrar dene' }).click();
  await p.getByRole('button', { name: 'İzle', exact: true }).waitFor({ timeout: 15000 });
  const clips = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get('clips'); t.onsuccess = () => r(t.result); }; }));
  const c = clips[0];
  console.log('chunks:', JSON.stringify(reqs), '| clip', c.start, c.end, c.lines.length, 'lines', c.questions.map((q) => q.q).join(','));
  if (JSON.stringify(reqs) !== '[[0,600],[600,1200],[1200,1500]]') fail('chunks');
  if (c.end !== 1500 || c.lines.length !== 6 || !c.lines.some((l) => l.text.includes('youtube captions'))) fail('merged clip');
  console.log('errors:', errs); if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
