// Dinleme: yazısız dinle → sorular (yanlışsa bir daha dinle) → dikte → metin + neden kaçırdın → özet.
const { chromium, devices } = require('playwright');
const SHOT = require('os').tmpdir() + '/ls-';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => {
    window.__spoken = [];
    window.speechSynthesis.speak = (u) => { window.__spoken.push({ t: u.text, r: u.rate, v: u.voice && u.voice.name }); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 15); };
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  await p.screenshot({ path: SHOT + 'home.png' });
  await p.getByRole('button', { name: /Dinleme/ }).click(); await p.waitForTimeout(600);
  await p.screenshot({ path: SHOT + 'intro.png' });
  for (let item = 0; item < 2; item++) {
    console.log('item', item, await p.locator('.listen-title').textContent());
    await p.getByRole('button', { name: '1.25×' }).click();
    await p.getByRole('button', { name: 'Dinle', exact: true }).click();
    await p.waitForSelector('.q-card', { timeout: 15000 });
    if (item === 0) await p.screenshot({ path: SHOT + 'questions.png' });
    // Her soruda önce yanlış bir seçenek dene (kilit + bir daha dinle), sonra doğru olanı bul
    const cards = await p.locator('.q-card').count();
    for (let q = 0; q < cards; q++) {
      for (let t = 0; t < 8; t++) {
        await p.waitForSelector('.speakers', { state: 'detached', timeout: 20000 });
        const card = p.locator('.q-card').nth(q);
        if (!(await card.locator('.opt:not([disabled])').count())) {
          const again = p.getByRole('button', { name: /Bir daha dinle/ });
          if (await card.locator('.opt.right').count()) break;
          await again.click(); await p.waitForTimeout(300);
          continue;
        }
        await card.locator('.opt:not([disabled])').first().click(); await p.waitForTimeout(150);
        if (await card.locator('.opt.right').count()) break;
      }
    }
    if (item === 0) await p.screenshot({ path: SHOT + 'answered.png' });
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(300);
    const dict = await p.evaluate(() => window.__spoken.at(-1));
    await p.getByRole('button', { name: 'Satırı dinle' }).click(); await p.waitForTimeout(800);
    // Yarısını yaz, bir kelimeyi yanlış yaz
    const spoken = await p.evaluate(() => window.__spoken.at(-1).t);
    const words = spoken.split(/\s+/);
    const typed = words.slice(0, Math.ceil(words.length / 2)).map((w, i) => (i === 1 && w.length > 4 ? w.slice(0, -1) + 'x' : w)).join(' ');
    await p.locator('.write-box').fill(typed);
    await p.getByRole('button', { name: 'Kontrol et' }).click(); await p.waitForTimeout(300);
    console.log('  dictation line:', spoken, '| typed:', typed, '|', await p.locator('.feedback .title').textContent());
    if (item === 0) await p.screenshot({ path: SHOT + 'dictation.png' });
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(300);
    console.log('  reasons:', (await p.locator('.reason b').allTextContents()).join(' / '));
    await p.locator('.t-line').first().click(); await p.waitForTimeout(400);
    if (item === 0) await p.screenshot({ path: SHOT + 'transcript.png', fullPage: true });
    await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(500);
  }
  await p.waitForSelector('.stats');
  console.log('summary:', (await p.locator('.stats').textContent()), '|', await p.locator('.card.report').textContent().catch(() => '-'));
  await p.screenshot({ path: SHOT + 'summary.png' });
  const rates = await p.evaluate(() => [...new Set(window.__spoken.map((s) => s.r))]);
  console.log('rates used:', rates.join(','));
  await p.getByRole('button', { name: 'Bir tane daha' }).click(); await p.waitForTimeout(500);
  console.log('third item:', await p.locator('.listen-title').textContent());
  await p.getByRole('button', { name: /geç/i }).click(); await p.waitForTimeout(500);
  console.log('after skip summary:', await p.locator('.stats').count());
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(500);
  await p.goto('http://localhost:4173/#/report'); await p.waitForTimeout(600);
  console.log('report has listening day:', await p.locator('.day-row').count());
  console.log('errors:', errs);
  await b.close();
})();
