// Kartlar: deste kaynaklardan dolar (ders, sahne, dinleme + yapay zekâ çevirisi, havuz), kart çevrilir,
// sesi/örneği açılır, Bildim/Bilemedim kutu takvimini günceller; ana ekranda rozet.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-cards.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const W = 'https://fake-worker.test';
const listening = require(path.join(__dirname, '..', 'content', 'listening.json'));
const words = new Set(require(path.join(__dirname, '..', 'content', 'words.json')).map((w) => w.text.toLowerCase()));
const LI = listening.find((x) => Object.keys(x.vocab).filter((k) => !words.has(k.toLowerCase())).length >= 2);
const day = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, permissions: ['microphone'] });
  let translateCalls = 0; const spoken = []; let nextSay = ''; let transcribes = 0;
  await ctx.addInitScript(() => { window.__spoken = []; window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 20); }; });
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/chat') {
      translateCalls++;
      const prompt = req.postDataJSON().messages[0].content;
      const out = {}; for (const m of prompt.matchAll(/^- (.+?)(?:  \(in:|$)/gm)) out[m[1]] = 'çeviri-' + m[1];
      return route.fulfill({ status: 200, headers: { ...h, 'x-provider': 'gemini-lite' }, body: JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }) });
    }
    if (url.pathname === '/api/transcribe') { transcribes++; return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: nextSay, noSpeech: 0.01, words: [] }) }); }
    if (url.pathname === '/api/tts') return route.fulfill({ status: 503, headers: h, body: '{}' });
    return route.fulfill({ status: 200, headers: h, body: 'null' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  // Kaynaklar: derste öğrenilmiş kelime, kaydedilmiş kesit, dinlenmiş metin
  await p.evaluate(({ day, li }) => new Promise((r) => {
    const q = indexedDB.open('englishbird');
    q.onsuccess = () => {
      const tx = q.result.transaction(['items', 'meta'], 'readwrite');
      tx.objectStore('items').put({ id: 'w-spicy', type: 'word', rung: 2, introducedOn: day, lastSeen: day, spontaneousUses: 0, attempts: [{ at: '', kind: 'recall', correct: true, helped: false }], card: null });
      tx.objectStore('meta').put([{ id: 'c1', videoId: 'abcdefghijk', start: 0, end: 60, title: 'Sahne', task: '', cefr: 'B1', domain: 'social', lines: [{ t: 1, s: 'A', text: 'I was wondering if you could help me with the couch.' }, { t: 4, s: 'B', text: 'Fine, but stop making such a fuss about it.' }], questions: [], dictation: 0, vocab: { fuss: 'yaygara' }, source: 'ai', addedAt: '', practiced: 1 }], 'clips');
      tx.objectStore('meta').put([{ id: li, day, at: '', cefr: 'B1', domain: 'food', rate: 1, listens: 1, qFirst: 1, qTotal: 2, dictWords: 5, dictMissed: 1, reasons: {} }], 'listenHistory');
      tx.oncomplete = r;
    };
  }), { day, li: LI.id });

  await p.goto('http://localhost:4173/#/cards'); await p.waitForTimeout(2500);
  const deck = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get('deck'); t.onsuccess = () => r(t.result); }; }));
  const cards = Object.values(deck.cards);
  const bySrc = cards.reduce((m, c) => ((m[c.src] = (m[c.src] ?? 0) + 1), m), {});
  const lv = Object.keys(LI.vocab).filter((k) => !words.has(k.toLowerCase()));
  const translated = cards.filter((c) => c.src === 'dinleme' && c.tr.startsWith('çeviri-'));
  console.log('sources:', JSON.stringify(bySrc), '| listening item', LI.id, lv.join(','), '| translated', translated.length, '| calls', translateCalls);
  const wonder = deck.cards['i was wondering if'];
  console.log('clip pattern card:', JSON.stringify(wonder && { kind: wonder.kind, tr: wonder.tr, ex: wonder.ex, src: wonder.src }));
  if (!deck.cards.spicy || deck.cards.spicy.src !== 'ders') fail('ders card');
  if (deck.cards.fuss?.tr !== 'yaygara' || deck.cards.fuss.src !== 'sahne' || !/fuss/.test(deck.cards.fuss.ex)) fail('clip vocab card');
  if (!wonder || wonder.kind !== 'pattern' || wonder.src !== 'sahne' || !/couch/.test(wonder.ex)) fail('clip pattern match');
  if (!translated.length || !translateCalls) fail('listening translation');
  if ((bySrc.havuz ?? 0) < 5) fail('daily pool');
  const home = await p.locator('.cards-home').textContent();
  console.log('deck screen:', home.replace(/\s+/g, ' ').slice(0, 140));
  await p.locator('.cards-home').screenshot({ path: require('os').tmpdir() + '/cards-home.png' });

  // Sadece kalıplar: başla → çevir → örnek → Bildim; ikinci kart Bilemedim → sonda yine gelir
  await p.getByRole('button', { name: /^Kalıp/ }).click();
  const nToday = +(await p.locator('.deck-stack .top b').textContent());
  await p.getByRole('button', { name: 'Başla' }).click(); await p.waitForTimeout(400);
  const front1 = await p.locator('.face.front .face-text').textContent();
  const ears = await p.evaluate(() => window.__spoken.slice());
  await p.locator('.flip').click(); await p.waitForTimeout(600);
  const back1 = await p.locator('.face.back').textContent();
  if (await p.getByRole('button', { name: 'Örnek' }).count()) { await p.getByRole('button', { name: 'Örnek' }).click(); console.log('example:', await p.locator('.example-line').textContent(), '| mark:', await p.locator('.example-line mark').textContent().catch(() => '-')); }
  await p.getByRole('button', { name: 'Yavaş dinle' }).click(); await p.waitForTimeout(100);
  await p.locator('.flip-step').screenshot({ path: require('os').tmpdir() + '/cards-back.png' });
  console.log('card 1:', front1, '→', back1, '| auto-spoken:', ears.join(' / '));
  await p.getByRole('button', { name: /Bildim/ }).click(); await p.waitForTimeout(300);
  const front2 = await p.locator('.face.front .face-text').textContent();
  await p.locator('.flip').click(); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Bilemedim/ }).click(); await p.waitForTimeout(300);
  let guard = 0; const seenFronts = [front1, front2];
  while ((await p.locator('.flip').count()) && guard++ < 40) {
    seenFronts.push(await p.locator('.face.front .face-text').textContent());
    await p.locator('.flip').click(); await p.waitForTimeout(450);
    await p.getByRole('button', { name: /Bildim/ }).click(); await p.waitForTimeout(250);
  }
  const score = await p.locator('.cards-score').textContent();
  console.log('studied', seenFronts.length, 'of', nToday, '| repeats of card 2:', seenFronts.filter((x) => x === front2).length, '| score', score);
  if (seenFronts.length !== nToday + 1 || seenFronts.filter((x) => x === front2).length !== 2) fail('queue / requeue');
  const after = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get('deck'); t.onsuccess = () => r(t.result); }; }));
  const c1 = Object.values(after.cards).find((c) => c.en === front1);
  console.log('card1 box/due:', c1.box, c1.due, '| newToday:', JSON.stringify(after.newToday));
  if (c1.box !== 1 || c1.due <= day) fail('grade schedule');
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(300);

  // Sesli mod: Türkçe önde, İngilizcesini söyle → otomatik kontrol, kart döner
  await p.getByRole('button', { name: /Sesli/ }).click();
  await p.getByRole('button', { name: 'Serbest çalış' }).click(); await p.waitForTimeout(400);
  const enOf = async () => { const tr = await p.locator('.face.front .face-text').textContent(); return Object.values(after.cards).find((c) => c.tr === tr)?.en; };
  const press = async () => { const t = p.locator('.talk-btn').first(); const box = await t.boundingBox(); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up(); await p.waitForSelector('.said-line', { timeout: 8000 }); };
  const en1 = await enOf();
  nextSay = 'Um, ' + en1.replace(/…|\.\.\./g, ' something ').replace(/\([^)]*\)/g, ' ') + '.';
  await press();
  const s1 = await p.locator('.said-line').getAttribute('class');
  const flipped1 = await p.locator('.flip.is-flipped').count();
  console.log('voice 1:', en1, '| said:', nextSay, '|', s1, '| flipped', flipped1);
  if (!/good/.test(s1) || !flipped1) fail('voice correct');
  await p.locator('.flip-step').screenshot({ path: require('os').tmpdir() + '/cards-voice.png' });
  await p.getByRole('button', { name: /Bildim/ }).click(); await p.waitForTimeout(300);
  nextSay = 'I have no idea';
  await press();
  const s2 = await p.locator('.said-line').getAttribute('class');
  console.log('voice 2:', s2, '| primary:', await p.locator('.answer-row .primary').textContent());
  if (!/bad/.test(s2)) fail('voice wrong');
  await p.getByRole('button', { name: /Bilemedim/ }).click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Göster' }).click(); await p.waitForTimeout(400);
  if (!(await p.locator('.flip.is-flipped').count()) || (await p.locator('.said-line').count())) fail('show without speaking');
  console.log('transcribes', transcribes);
  // Ana ekran rozeti: kalan (kelime) kartlar
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(1200);
  console.log('home badge:', await p.locator('.cards-btn .badge').textContent().catch(() => 'yok'));
  console.log('errors:', errs);
  if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
