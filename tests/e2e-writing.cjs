// Cümle kurma (yazarak): günlük oturumdan sonra yaz, yapay zekâ değerlendirsin (sahte Worker).
const { chromium, devices } = require('playwright');
const path = require('path');
const words = require(path.join(__dirname, '..', 'content', 'words.json'));
const SHOT = require('os').tmpdir() + '/wr-';
const W = 'https://fake-worker.test';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const all = words.map((w) => w.text).join(' . ');
  await ctx.addInitScript((say) => {
    window.__say = say;
    class FakeRec { start() { setTimeout(() => this.onresult && this.onresult({ resultIndex: 0, results: { length: 1, 0: Object.assign([{ transcript: window.__say, confidence: 0.9 }], { isFinal: true }) } }), 30); }
      stop() { setTimeout(() => this.onend && this.onend(), 20); } abort() {} }
    window.webkitSpeechRecognition = FakeRec; window.SpeechRecognition = FakeRec;
    window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 10);
  }, all);
  let writeCalls = 0;
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    let body = null; try { body = req.postDataJSON(); } catch {}
    if (url.pathname === '/api/chat') {
      const p = body.messages[0].content;
      let content = '{}';
      if (p.includes('WROTE')) {
        writeCalls++;
        const ok = writeCalls % 2 === 0; // ilk deneme yanlış, düzeltince doğru
        content = JSON.stringify({ ok, usedTarget: true, better: 'Could we get the bill, please?', whyTr: ok ? 'Güzel.' : 'Rica için "Could we" daha doğal.', spelling: ok ? [] : ['plese→please'], mineTr: 'Bence şimdi hesabı alabiliriz', betterTr: 'Hesabı alabilir miyiz, lütfen?' });
      } else if (p.includes('practice material')) content = JSON.stringify({ items: {} });
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    if (url.pathname === '/api/backup' && req.method() === 'GET') return route.fulfill({ status: 200, headers: h, body: 'null' });
    return route.fulfill({ status: 200, headers: h, body: '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  // 1) Önce kelime öğrenmeden: uyarı ekranı
  await p.goto('http://localhost:4173/#/session/writing'); await p.waitForTimeout(1200);
  console.log('empty:', await p.locator('.bubble').first().textContent().catch(() => 'NO'));
  // 2) Hızlı oturum (Worker'sız, sahte ses)
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /Hızlı/ }).click();
  for (let i = 0; i < 260; i++) {
    await p.waitForTimeout(100);
    if (await p.locator('.stats').count()) break;
    const dev0 = p.getByRole('button', { name: 'Devam' }); if (await dev0.count()) { await dev0.click(); continue; }
    const talk = p.locator('.talk-btn:not([disabled])').first();
    if (await talk.count()) { const box = await talk.boundingBox(); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(300); continue; }
    const opts = p.locator('.opt:not([disabled])');
    if (await opts.count() && !(await p.locator('.pattern-card').count())) await opts.first().click();
    const dev = p.getByRole('button', { name: 'Devam' }); if (await dev.count()) await dev.click();
  }
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(400);
  // 3) Worker bağla, Cümle kur
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W); await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(600);
  await p.screenshot({ path: SHOT + 'home.png' });
  if (await p.getByRole('button', { name: /Daha fazla/ }).count()) await p.getByRole('button', { name: /Daha fazla/ }).click(); await p.getByRole('button', { name: /Cümle kur/ }).click(); await p.waitForTimeout(1500);
  let shots = 0;
  for (let i = 0; i < 40; i++) {
    if (await p.locator('.stats').count()) break;
    if (await p.locator('.write-box').count()) {
      await p.locator('.write-box').fill('I think we could get the bill now plese');
      if (shots === 0) await p.screenshot({ path: SHOT + 'write.png' });
      await p.getByRole('button', { name: 'Kontrol et' }).click(); await p.waitForTimeout(500);
      if (shots++ === 0) await p.screenshot({ path: SHOT + 'result.png' });
      if (await p.getByRole('button', { name: /Düzeltip tekrar yaz/ }).count()) { await p.getByRole('button', { name: /Düzeltip tekrar yaz/ }).click(); continue; }
    }
    const dev = p.getByRole('button', { name: 'Devam' }); if (await dev.count()) await dev.click();
    await p.waitForTimeout(200);
  }
  console.log('closing:', await p.locator('.report').textContent().catch(() => 'NO'));
  console.log('write calls:', writeCalls, 'errors:', errs);
  await b.close();
})();
