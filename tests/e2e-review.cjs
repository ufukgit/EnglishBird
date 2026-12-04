// Kelime tekrarı etkinliği: günlük oturumdan sonra "Bugün öğrendiklerin" ile tekrar.
const { chromium, devices } = require('playwright');
const path = require('path');
const words = require(path.join(__dirname, '..', 'content', 'words.json'));
const SHOT = require('os').tmpdir() + '/rv-';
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
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  async function play(maxSteps) {
    const seen = [];
    for (let i = 0; i < maxSteps; i++) {
      await p.waitForTimeout(110);
      if (await p.locator('.stats').count()) break;
      const bub = (await p.locator('.step .bubble').count()) ? await p.locator('.step .bubble').first().textContent() : 'x';
      if (seen[seen.length - 1] !== bub) seen.push(bub);
      // Önce Devam: "neredeyse" durumunda konuşma düğmesi de görünür, ama adım Devam ile ilerler
      const next = p.getByRole('button', { name: 'Devam' });
      if (await next.count()) { await next.click(); continue; }
      const talk = p.locator('.talk-btn:not([disabled])').first();
      if (await talk.count()) { const box = await talk.boundingBox(); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(300); continue; }
      const opts = p.locator('.opt:not([disabled])');
      if (await opts.count() && !(await p.locator('.pattern-card').count())) { await opts.first().click(); await p.waitForTimeout(100); }
      const dev = p.getByRole('button', { name: 'Devam' });
      if (await dev.count()) await dev.click();
    }
    return seen;
  }
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  await p.getByRole('button', { name: /Hızlı/ }).click();
  await play(120);
  await p.getByRole('button', { name: 'Tamam' }).click();
  await p.waitForTimeout(500);
  await p.screenshot({ path: SHOT + 'home.png' });
  if (await p.getByRole('button', { name: /Daha fazla/ }).count()) await p.getByRole('button', { name: /Daha fazla/ }).click(); await p.getByRole('button', { name: /Kelime tekrarı/ }).click(); await p.waitForTimeout(700);
  await p.screenshot({ path: SHOT + 'menu.png' });
  console.log('menu:', (await p.locator('.review-opt').allTextContents()).join(' | '));
  await p.getByRole('button', { name: /Bugün öğrendiklerin/ }).click(); await p.waitForTimeout(800);
  const seen = await play(150);
  console.log('review steps:', seen.join(' → '));
  console.log('closing:', await p.locator('.report').textContent().catch(() => 'NO'));
  await p.getByRole('button', { name: 'Tamam' }).click().catch(() => {});
  await p.waitForTimeout(500);
  console.log('after:', await p.evaluate(() => location.hash));
  // Kalıp tekrarı
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(600);
  if (await p.getByRole('button', { name: /Daha fazla/ }).count()) await p.getByRole('button', { name: /Daha fazla/ }).click(); await p.getByRole('button', { name: /Kalıp tekrarı/ }).click(); await p.waitForTimeout(700);
  await p.screenshot({ path: SHOT + 'pmenu.png' });
  console.log('pattern menu:', (await p.locator('.review-opt').allTextContents()).join(' | '));
  await p.getByRole('button', { name: /Günün kalıbı/ }).click(); await p.waitForTimeout(800);
  console.log('pattern steps:', (await play(120)).join(' → '));
  console.log('pattern closing:', await p.locator('.report').textContent().catch(() => 'NO'));
  // Kütüphaneden seç ve tekrar et
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /Seç ve tekrar et/ }).click();
  console.log('filters:', (await p.locator('.small-seg button').allTextContents()).join(' | '));
  const itemsEls = p.locator('.list-item');
  await itemsEls.nth(0).click();
  // öğrenilmemiş bir kelimeyi aramayla bul ve seç
  await p.locator('.search').fill('laundry'); await p.waitForTimeout(200);
  await p.locator('.list-item').first().click();
  await p.locator('.search').fill(''); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOT + 'select.png' });
  await p.screenshot({ path: SHOT + 'select2.png' });
  await p.getByRole('button', { name: /Seçilen 2 kelimeyi tekrar et/ }).click(); await p.waitForTimeout(800);
  console.log('custom steps:', (await play(80)).join(' → '));
  console.log('custom closing:', await p.locator('.report').textContent().catch(() => 'NO'));
  await p.getByRole('button', { name: 'Tamam' }).click().catch(() => {}); await p.waitForTimeout(400);
  console.log('custom after:', await p.evaluate(() => location.hash));
  console.log('errors:', errs);
  await b.close();
})();
