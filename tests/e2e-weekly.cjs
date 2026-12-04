// Haftalık rapor: iki haftalık sahte geçmiş. Geçen hafta açılmamış → ana ekranda haber; rapor sayıları, seviye değişimi,
// 3 zayıf yön ve geçen haftanın odağının durumu doğru olmalı.
const { chromium, devices } = require('playwright');
const path = require('path');
const C = (f) => require(path.join(__dirname, '..', 'content', f));
const SCN = C('scenarios.speaking.json'), LIS = C('listening.json');
const SHOT = require('os').tmpdir() + '/wr-';

const sessionDay = () => { const d = new Date(Date.now() - 6 * 3600000); return d.toISOString().slice(0, 10); }; // UTC yaklaşık
const add = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const mondayOf = (d) => add(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));

(async () => {
  const today = sessionDay();
  const mon = mondayOf(today), lastMon = add(mon, -7);
  const sess = (id, day, kind, speakMin, listenMin = 0) => ({ id, day, kind, startedAt: day + 'T18:00:00.000Z', endedAt: new Date(Date.parse(day + 'T18:00:00.000Z') + (listenMin || speakMin + 5) * 60000).toISOString(),
    speakingMs: speakMin * 60000, newItems: [], reviewed: 0, recallCorrect: 0, recallTotal: 0, rungUps: 0, scenarioSkipped: false, helpUsed: 0, reportLines: ['x'] });
  const sessions = [
    sess('a', add(lastMon, 0), 'deep', 6), sess('b', add(lastMon, 2), 'quick', 3), sess('c', add(lastMon, 2), 'listening', 0, 8),
    sess('d', mon, 'deep', 9), sess('e', today, 'quick', 4), sess('f', today, 'listening', 0, 10),
  ];
  const food = SCN.filter((s) => s.domain === 'food').slice(0, 3);
  const scen = [
    { id: food[0].id, base: 'x', day: add(lastMon, 0), success: false },
    { id: food[1].id, base: 'y', day: add(lastMon, 2), success: false },
    { id: food[2].id, base: 'z', day: mon, success: true },
  ];
  const lh = [
    { id: LIS[3].id, day: add(lastMon, 2), at: lastMon, cefr: 'A2', domain: 'food', rate: 1, listens: 1, qFirst: 1, qTotal: 3, dictWords: 10, dictMissed: 6, reasons: { number: 4 }, missed: ['fifteen'] },
    { id: LIS[9].id, day: today, at: today, cefr: 'A2', domain: 'shop', rate: 1, listens: 1, qFirst: 3, qTotal: 3, dictWords: 10, dictMissed: 2, reasons: { number: 1 }, missed: ['to'] },
  ];
  const levelLog = [{ day: add(lastMon, -3), speak: 4, listen: 4 }, { day: add(lastMon, 3), speak: 5, listen: 4 }, { day: mon, speak: 6, listen: 5 }];
  const snaps = [{ key: lastMon, speak: 5, listen: 4, top: [
    { key: 'listen-reason:number', title: 'Dinleme: Sayı ve isimler', action: 'x', severity: 0.9 },
    { key: 'grammar:tense', title: 'Zaman seçimi', action: 'x', severity: 0.6 },
  ] }];
  const now = new Date().toISOString();
  const err = (id, tag) => ({ id, type: 'error', error: { quote: 'q ' + id, better: 'b ' + id, whyTr: 'x', kind: 'grammar', tag }, rung: 1, card: null, introducedOn: today, lastSeen: today, spontaneousUses: 0, attempts: [{ at: now, kind: 'fix', correct: false, helped: false }] });

  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(900);
  await p.evaluate((d) => new Promise((res) => {
    const r = indexedDB.open('englishbird');
    r.onsuccess = () => {
      const tx = r.result.transaction(['meta', 'items', 'sessions'], 'readwrite');
      const m = tx.objectStore('meta');
      m.put(d.scen, 'scenarioHistory'); m.put(d.lh, 'listenHistory'); m.put(d.levelLog, 'levelLog'); m.put(d.snaps, 'weekSnapshots'); m.delete('focus');
      for (const s of d.sessions) tx.objectStore('sessions').put(s);
      for (const e of d.errs) tx.objectStore('items').put(e);
      tx.oncomplete = res;
    };
  }), { scen, lh, levelLog, snaps, sessions, errs: [err('e1', 'articles'), err('e2', 'articles')] });
  await p.reload(); await p.waitForTimeout(1000);
  const notice = p.getByRole('button', { name: /Geçen haftanın raporu hazır/ });
  console.log('home notice:', await notice.count());
  if (!(await notice.count())) throw new Error('haftalık rapor haberi yok');
  await notice.click(); await p.waitForTimeout(800);
  const read = async () => ({
    title: (await p.locator('.week-nav b').textContent()).trim(),
    stats: (await p.locator('.stats .stat').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')),
    grid: (await p.locator('.week-grid > div').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')),
    levels: (await p.locator('.level-head').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')),
    weak: await p.locator('.weak-card b').allTextContents(),
    last: (await p.locator('.day-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')),
  });
  const last = await read();
  console.log('LAST WEEK', JSON.stringify(last, null, 1));
  await p.screenshot({ path: SHOT + 'last.png', fullPage: true });
  if (!last.stats[0].includes('9 dk')) throw new Error('geçen hafta konuşma 9 dk olmalı');
  await p.getByRole('button', { name: 'Sonraki hafta' }).click(); await p.waitForTimeout(800);
  const cur = await read();
  console.log('THIS WEEK', JSON.stringify(cur, null, 1));
  await p.screenshot({ path: SHOT + 'this.png', fullPage: true });
  if (!cur.stats[0].includes('13 dk') || !cur.stats[0].includes('▲ 4')) throw new Error('bu hafta konuşma 13 dk ▲4 olmalı');
  if (!cur.levels[0].includes('B1-1') || !cur.levels[0].includes('▲ 1')) throw new Error('konuşma seviyesi B1-1 ▲1 olmalı');
  if (cur.weak.length < 1 || cur.weak.length > 3) throw new Error('1–3 zayıf yön bekleniyordu');
  if (!cur.last.some((l) => l.includes('Zaman seçimi') && l.includes('artık'))) throw new Error('geçen haftanın odağı durumu yanlış');
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(600);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(900);
  console.log('home notice after viewing:', await p.getByRole('button', { name: /Geçen haftanın raporu hazır/ }).count());
  console.log('errors:', errs);
  await b.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
