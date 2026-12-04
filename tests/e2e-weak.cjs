// Zayıf yön motoru: sahte geçmiş yüklenir (yemek senaryolarında başarısızlık, "yanlış anlaşılma" olayında zorlanma,
// artikel hataları, telaffuz, dinlemede sayı kaçırma). Rapor bunları sıralamalı; günün planı, tekrar ve dinleme seçimi değişmeli.
const { chromium, devices } = require('playwright');
const path = require('path');
const C = (f) => require(path.join(__dirname, '..', 'content', f));
const SCN = C('scenarios.speaking.json'), WORDS = C('words.json'), LIS = C('listening.json');
const SHOT = require('os').tmpdir() + '/wk-';

const day = (n) => { const d = new Date(Date.now() - n * 86400000); return d.toISOString().slice(0, 10); };
(async () => {
  const food = SCN.filter((s) => s.domain === 'health').slice(0, 4); // zayıf alan: sağlık (müfredatta 5. gün)
  const mis = SCN.filter((s) => s.twistType === 'misunderstanding' && s.domain !== 'health').slice(0, 3);
  const other = SCN.filter((s) => s.domain === 'work').slice(0, 3);
  const hist = [
    ...food.map((s, i) => ({ id: s.id, base: s.id.split('-').slice(0, 3).join('-'), day: day(2 + i), success: i === 0, twistOk: i === 0 })),
    ...mis.map((s, i) => ({ id: s.id, base: s.id.split('-').slice(0, 3).join('-'), day: day(3 + i), success: true, twistOk: false })),
    ...other.map((s, i) => ({ id: s.id, base: s.id.split('-').slice(0, 3).join('-'), day: day(1 + i), success: true, twistOk: true })),
  ];
  const now = new Date().toISOString();
  const err = (id, quote, better, tag, fails) => ({ id, type: 'error', error: { quote, better, whyTr: 'x', kind: 'grammar', tag }, rung: 1, card: null, introducedOn: day(4), lastSeen: day(1), spontaneousUses: 0,
    attempts: Array.from({ length: fails }, () => ({ at: now, kind: 'fix', correct: false, helped: false })) });
  const errors = [
    err('err-a1', 'I want table for two', 'I would like a table for two', 'article', 1),
    err('err-a2', 'Can I have bill', 'Can I have the bill', 'articles', 1),
    err('err-a3', 'It is good idea', 'It is a good idea', 'articles', 0),
    err('err-p1', 'I arrived to London', 'I arrived in London', 'prepositions', 0),
  ];
  const NUM = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half past|quarter)\b/i;
  const numberItems = LIS.filter((x) => x.lines.filter((l) => NUM.test(l.text)).length >= 2);
  const lh = [0, 1, 2].map((i) => ({ id: LIS[i * 7].id, day: day(i + 1), at: now, cefr: 'A2', domain: 'transport', rate: 1, listens: 1, qFirst: 1, qTotal: 3, dictWords: 10, dictMissed: 5, reasons: { number: 3, linked: 1, other: 1 }, missed: ['fifteen', '7:40', 'to'] }));
  const pron = { thought: { count: 4, heard: 'tot', correct: 'thought', ipa: 'θɔːt', at: now }, world: { count: 3, heard: 'word', correct: 'world', ipa: 'wɜːld', at: now } };

  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => { window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 10); });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(900);
  const planBefore = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('englishbird'); r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').get('plan'); g.onsuccess = () => res(g.result); }; }));
  await p.evaluate(({ hist, errors, lh, pron }) => new Promise((res) => {
    const r = indexedDB.open('englishbird');
    r.onsuccess = () => {
      const tx = r.result.transaction(['meta', 'items'], 'readwrite');
      const m = tx.objectStore('meta');
      m.put(hist, 'scenarioHistory'); m.put(lh, 'listenHistory'); m.put(pron, 'pronIssues');
      m.delete('plan'); m.delete('focus');
      for (const e of errors) tx.objectStore('items').put(e);
      tx.oncomplete = res;
    };
  }), { hist, errors, lh, pron });
  // Yeni gün gibi: plan baştan kurulur (önceki planın sunulmamış öğeleri kuyruğa döner)
  await p.evaluate((plan) => new Promise((res) => { const r = indexedDB.open('englishbird'); r.onsuccess = () => { const tx = r.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put([...plan.newIds], 'queue'); tx.objectStore('meta').put(0, 'dayCount'); tx.oncomplete = res; }; }), planBefore);
  await p.reload(); await p.waitForTimeout(1200);
  const focusLine = await p.locator('.focus-line').textContent().catch(() => null);
  console.log('home focus:', focusLine);
  await p.screenshot({ path: SHOT + 'home.png' });
  const meta = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('englishbird'); r.onsuccess = () => { const s = r.result.transaction('meta').objectStore('meta'); const out = {}; let n = 2; for (const k of ['focus', 'plan']) { const g = s.get(k); g.onsuccess = () => { out[k] = g.result; if (--n === 0) res(out); }; } }; }));
  console.log('focus:', JSON.stringify({ ...meta.focus, top: meta.focus.top?.title }));
  const dom = (ids) => ids.map((id) => (WORDS.find((w) => w.id === id)?.domains ?? []).includes('health') ? 'H' : '.').join('');
  console.log('plan before:', dom(planBefore.newIds), ' after:', dom(meta.plan.newIds));
  if (meta.focus.domain !== 'health') throw new Error('zayıf alan health olmalı');
  if (meta.focus.twist !== 'misunderstanding') throw new Error('zayıf olay misunderstanding olmalı');
  if (meta.focus.listenReason !== 'number') throw new Error('dinleme nedeni number olmalı');
  if (!meta.focus.tags.includes('articles')) throw new Error('artikel zayıflığı yok');
  const share = (ids) => ids.filter((id) => (WORDS.find((w) => w.id === id)?.domains ?? []).includes('health')).length;
  if (share(meta.plan.newIds) < 3) throw new Error('plan sağlık kelimelerini öne almadı');

  await p.goto('http://localhost:4173/#/report'); await p.waitForTimeout(900);
  const titles = await p.locator('.weak-card b').allTextContents();
  console.log('report weaknesses:', titles.join(' | '));
  await p.screenshot({ path: SHOT + 'report.png', fullPage: true });
  await p.locator('.weak-card').first().screenshot({ path: SHOT + 'card.png' });

  // Dinleme: sayı içeren metinler öne gelmeli
  let numHits = 0;
  for (let k = 0; k < 4; k++) {
    await p.goto('http://localhost:4173/#/'); await p.waitForTimeout(300);
    await p.goto('http://localhost:4173/#/listen'); await p.waitForTimeout(700);
    const t = (await p.locator('.listen-title').textContent()).trim();
    const it = LIS.find((x) => x.title === t);
    const hit = numberItems.includes(it);
    numHits += hit ? 1 : 0;
  }
  console.log(`listening picks training numbers: ${numHits}/4 (base rate ${(numberItems.length / LIS.length).toFixed(2)})`);
  if (numHits < 3) throw new Error('dinleme seçimi sayı çalıştıran metinleri öne almadı');
  console.log('errors:', errs);
  await b.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
