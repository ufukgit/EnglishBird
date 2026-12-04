// Kulak eğitimi: zayıf "θ / t" geçmişi → raporda zayıf yön, sette θ/t çiftleri; 10 soru cevaplanır, kayıt ve özet doğru olmalı.
const { chromium, devices } = require('playwright');
const sessionDay = () => new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const TH = ['thin', 'tin', 'three', 'tree', 'thank', 'tank', 'both', 'boat', 'thought', 'taught', 'path', 'pat', 'faith', 'fate'];

(async () => {
  const today = sessionDay();
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => {
    window.__spoken = [];
    window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 120); };
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(900);
  const hist = [...Array(6)].map((_, i) => ({ day: today, key: 'pair:th-t', ok: i === 0 }));
  await p.evaluate((h) => new Promise((res) => {
    const r = indexedDB.open('englishbird');
    r.onsuccess = () => {
      const tx = r.result.transaction(['meta'], 'readwrite');
      tx.objectStore('meta').put(h, 'microHistory'); tx.objectStore('meta').delete('focus');
      tx.oncomplete = res;
    };
  }), hist);

  // Rapor: zayıf yön görünmeli
  await p.goto('http://localhost:4173/#/report'); await p.waitForTimeout(900);
  const rep = await p.locator('main').innerText();
  if (!/Kulak: Ses ayrımı: θ \/ t/.test(rep)) throw new Error('raporda kulak zayıflığı yok');
  console.log('report weakness ok');

  await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(700);
  if (await p.getByRole('button', { name: /Daha fazla/ }).count()) await p.getByRole('button', { name: /Daha fazla/ }).click(); await p.locator('.micro-btn').click();
  await p.waitForSelector('.micro-card');
  let right = 0, th = 0, kinds = {};
  for (let i = 0; i < 10; i++) {
    await p.waitForFunction(() => [...document.querySelectorAll('.opt')].some((x) => !x.disabled));
    const said = await p.evaluate(() => window.__spoken.at(-1));
    const kind = await p.locator('.micro-kind').innerText();
    kinds[kind.split('·')[0].trim()] = (kinds[kind.split('·')[0].trim()] || 0) + 1;
    if (TH.includes(said)) th++;
    const show = (await p.locator('.micro-show').count()) ? await p.locator('.micro-show').innerText() : null;
    const opts = await p.locator('.opt').allInnerTexts();
    let idx = opts.findIndex((o) => o === said || (show && show.replace('___', o) === said));
    if (idx < 0) idx = opts.findIndex((o) => /^\d+$/.test(o) && new RegExp(`\\b${o}\\b`).test(said));
    if (idx < 0) idx = 0;
    await p.locator('.opt').nth(idx).click();
    await p.waitForSelector('.micro-explain');
    if ((await p.locator('.opt.right').nth(0).innerText()) === opts[idx]) right++;
    if (i === 0 && (await p.getByRole('button', { name: /İkisini art arda/ }).count())) {
      const n0 = await p.evaluate(() => window.__spoken.length);
      await p.getByRole('button', { name: /İkisini art arda/ }).click(); await p.waitForTimeout(1200);
      const n1 = await p.evaluate(() => window.__spoken.length);
      if (n1 - n0 !== 2) throw new Error('ikisini dinle 2 ses çalmadı');
    }
    await p.getByRole('button', { name: /Devam|Tamam|Sonraki/ }).last().click();
  }
  console.log('kinds', kinds, 'th items', th, 'right', right);
  if (th < 1) throw new Error('zayıf θ/t çifti sette yok');
  if (Object.keys(kinds).length < 3) throw new Error('tür çeşitliliği az');
  await p.waitForSelector('.micro-sum');
  const sum = await p.locator('.stats').innerText();
  if (!sum.includes(`${right}/10`)) throw new Error('özet sayısı yanlış: ' + sum);
  const after = await p.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('englishbird');
    r.onsuccess = () => {
      const tx = r.result.transaction(['meta', 'sessions']);
      const q = tx.objectStore('meta').get('microHistory');
      const s = tx.objectStore('sessions').getAll();
      tx.oncomplete = () => res({ n: q.result.length, micro: s.result.filter((x) => x.kind === 'micro').length });
    };
  }));
  console.log('after', after);
  if (after.n !== 16 || after.micro !== 1) throw new Error('kayıt yanlış');
  await p.screenshot({ path: require('os').tmpdir() + '/micro-sum.png' });
  if (errs.length) throw new Error(errs.join('\n'));
  console.log('OK');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
