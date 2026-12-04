// Seviye testi: B1 düzeyinde sahte öğrenci. Dinlemede B1'e kadar doğru, üstünde yanlış;
// konuşmada değerlendirici B1-2 der. Sonuç B1 civarı çıkmalı; ana ekran ve rapor güncellenmeli.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-level.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const LIS = require(path.join(__dirname, '..', 'content', 'listening.json'));
const SHOT = require('os').tmpdir() + '/lv-';
const W = 'https://fake-worker.test';
const LV = ['A1', 'A2', 'B1', 'B2', 'C1'];
const stepIdx = (l) => LV.indexOf(l.slice(0, 2)) * 3 + (+l[3] - 1);
const TRUE = 7; // B1-2

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  await ctx.addInitScript(() => {
    window.__spoken = [];
    window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 15); };
  });
  const judged = [];
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const body = (() => { try { return req.postDataJSON(); } catch { return null; } })();
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe')
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: 'Well, I think it depends because there are some good things but also some problems, so I would say yes in general.', noSpeech: 0.01, words: [] }) });
    if (url.pathname === '/api/chat') {
      const p = body.messages[0].content;
      const m = /target level ([A-C][12]-[123])/.exec(p);
      let content = '{}';
      if (m) {
        const d = stepIdx(m[1]);
        judged.push(m[1]);
        content = JSON.stringify({ estimate: 'B1-2', score: d <= TRUE - 1 ? 0.9 : d <= TRUE + 1 ? 0.6 : 0.25, weak: d > TRUE ? ['vocabulary', 'coherence'] : ['grammar'], noteTr: 'Fikrini net söyledin; örnek ekle.' });
      }
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    if (url.pathname === '/api/backup' && req.method() === 'GET') return route.fulfill({ status: 200, headers: h, body: 'null' });
    return route.fulfill({ status: 200, headers: h, body: '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret');
  await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  console.log('home pill before:', await p.locator('.pill.blue').textContent());
  await p.screenshot({ path: SHOT + 'home.png' });
  await p.getByRole('button', { name: /Seviye testi/ }).click(); await p.waitForTimeout(500);
  await p.screenshot({ path: SHOT + 'intro.png' });
  await p.getByRole('button', { name: 'Başla', exact: true }).click(); await p.waitForTimeout(500);

  // ---------- Dinleme ----------
  const seenL = [];
  for (let i = 0; i < 6; i++) {
    const title = (await p.locator('.listen-title').textContent()).trim();
    const item = LIS.find((x) => x.title === title);
    const knows = LV.indexOf(item.cefr) <= 2 && !(item.cefr === 'B1' && item.speed === 'fast');
    seenL.push(`${item.cefr}${item.speed === 'fast' ? '+' : ''}:${knows ? 'ok' : 'x'}`);
    if (i === 0) await p.screenshot({ path: SHOT + 'l-intro.png' });
    await p.getByRole('button', { name: 'Dinle', exact: true }).click();
    await p.waitForSelector('.q-card', { timeout: 15000 });
    await p.waitForSelector('.speakers', { state: 'detached', timeout: 20000 });
    const cards = await p.locator('.q-card').count();
    for (let q = 0; q < cards; q++) {
      const want = knows ? item.questions[q].options[0] : item.questions[q].options[1];
      await p.locator('.q-card').nth(q).getByRole('button', { name: want, exact: true }).click();
      await p.waitForTimeout(100);
    }
    if (i === 0) await p.screenshot({ path: SHOT + 'l-questions.png' });
    // Testte her soruya tek hak: hepsi kilitlenmiş olmalı
    const open = await p.locator('.q-card .opt:not([disabled])').count();
    if (open) throw new Error('test modunda açık seçenek kaldı');
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(300);
    if (knows) {
      await p.locator('.write-box').fill(item.lines[item.dictation].text);
      await p.getByRole('button', { name: 'Kontrol et' }).click();
    } else await p.getByRole('button', { name: 'Yazamadım' }).click();
    await p.waitForTimeout(250);
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(400);
    // Metin ekranı testte yok: doğrudan sonraki göreve geçilmeli
    if (await p.locator('.transcript').count()) throw new Error('test modunda metin ekranı açıldı');
  }
  console.log('listening items:', seenL.join(' '));

  // ---------- Konuşma ----------
  for (let i = 0; i < 6; i++) {
    await p.waitForSelector('.talk-btn', { timeout: 10000 });
    const task = (await p.locator('.listen-title').textContent()).trim();
    if (i === 2) {
      await p.getByRole('button', { name: 'Bilmiyorum' }).click(); await p.waitForTimeout(400);
      console.log('  skipped:', task);
      continue;
    }
    if (i === 0) await p.screenshot({ path: SHOT + 's-task.png' });
    await p.locator('.talk-btn').first().click(); await p.waitForTimeout(1200);
    await p.locator('.talk-btn').first().click();
    await p.waitForSelector('.you', { timeout: 10000 });
    await p.getByRole('button', { name: 'Devam' }).waitFor({ timeout: 10000 });
    if (i === 0) await p.screenshot({ path: SHOT + 's-judged.png' });
    console.log('  task:', task, '|', (await p.locator('.card .muted.small').first().textContent().catch(() => '')).slice(0, 40));
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(400);
  }
  console.log('judged targets:', judged.join(' '));

  // ---------- Sonuç ----------
  await p.waitForSelector('.level-big', { timeout: 10000 });
  const levels = await p.locator('.level-big').allTextContents();
  console.log('result:', levels.join(' / '));
  await p.screenshot({ path: SHOT + 'result.png', fullPage: true });
  for (const l of levels) if (Math.abs(stepIdx(l) - TRUE) > 2) throw new Error('seviye beklenenden uzak: ' + l);
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(800);
  console.log('home pill after:', await p.locator('.pill.blue').textContent());
  console.log('test button still on home:', await p.getByRole('button', { name: /Seviye testi/ }).count());
  await p.goto('http://localhost:4173/#/report'); await p.waitForTimeout(700);
  console.log('report levels:', (await p.locator('.level-big').allTextContents()).join(' / '));
  await p.locator('.level-card').first().screenshot({ path: SHOT + 'report.png' });
  // Yalnız dinleme ile yeniden ölç
  await p.getByRole('button', { name: 'Yeniden ölç' }).click(); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Sadece konuşma' }).click(); await p.waitForTimeout(400);
  console.log('speak-only first task:', await p.locator('.listen-title').textContent());
  console.log('errors:', errs);
  await b.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
