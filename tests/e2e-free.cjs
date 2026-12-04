// Serbest konuşma + eller serbest: konu/seviye seç, düğmeye basmadan art arda konuş (sessizlik algılama),
// hiç konuşmayınca dur, Bitir → düzeltme kartları. Sahte Worker; ses düzeyi AnalyserNode taklidiyle verilir.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-free.cjs
const { chromium, devices } = require('playwright');
const SHOT = require('os').tmpdir() + '/ft-';
const W = 'https://fake-worker.test';

function sse(obj) {
  const s = JSON.stringify(obj);
  return [s.slice(0, 30), s.slice(30)].map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
}

const memoryPrompts = [];
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  await ctx.addInitScript(() => {
    window.__level = 0; // sahte mikrofon düzeyi (RMS)
    AnalyserNode.prototype.getFloatTimeDomainData = function (buf) { buf.fill(window.__level); };
    window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 30);
  });
  let turn = 0; const systems = []; let transcribes = 0; let clicksOnMic = 0;
  const said = ['I love cooking pasta at home', 'My mother makes the best soup', 'I want try Japanese food'];
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') { const t = said[transcribes++ % said.length]; return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text: t, noSpeech: 0.01, words: [] }) }); }
    if (url.pathname === '/api/tts') return route.fulfill({ status: 503, headers: h, body: '{}' });
    if (url.pathname === '/api/chat') {
      const body = req.postDataJSON();
      if (body.stream) {
        turn++;
        systems.push(body.messages[0].content);
        return route.fulfill({ status: 200, headers: { ...h, 'content-type': 'text/event-stream' }, body: sse({ reply: `Oh nice! Tell me more, turn ${turn}?`, notes: { errors: [], targetWordsUsed: [], patternUsed: false, goalProgress: 0.3 }, done: false }) });
      }
      let content;
      if (body.messages[0].content.includes('memory notes')) { memoryPrompts.push(body.messages[0].content); content = JSON.stringify({ facts: ['Loves cooking pasta at home.', "Thinks their mother makes the best soup."], summary: 'Talked about home cooking; they want to try Japanese food.' }); }
      else if (body.purpose === 'analysis') content = JSON.stringify({ goalAchieved: true, corrections: [{ quote: 'I want try Japanese food', better: 'I want to try Japanese food.', whyTr: '"want" fiilinden sonra "to" gelir.', kind: 'grammar', tag: 'missing-word' }], goodUse: { quote: 'My mother makes the best soup', whyTr: 'Doğal.' }, itemEvidence: [], patternSpontaneous: false, weakSpotsTr: [], phrases: [{ en: 'hit the spot', tr: 'tam ilaç gibi gelmek', line: 'A bowl of soup really hits the spot.' }, { en: 'figure out', tr: 'çözmek, anlamak', line: 'Let me figure out the recipe.' }] });
      else content = JSON.stringify({ help: 'cook, recipe' });
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    return route.fulfill({ status: 200, headers: h, body: req.method() === 'GET' ? 'null' : '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret');
  await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(800);
  await p.screenshot({ path: SHOT + 'home.png' });
  await p.getByRole('button', { name: /Serbest konuşma/ }).click(); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Yemek' }).click();
  await p.getByRole('button', { name: 'B1' }).click();
  await p.screenshot({ path: SHOT + 'pick.png', fullPage: true });
  await p.getByRole('button', { name: 'Başla' }).click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /Eller serbest/ }).click(); await p.waitForTimeout(200);
  await p.screenshot({ path: SHOT + 'card.png' });
  await p.getByRole('button', { name: 'Başla' }).click();
  p.on('console', () => {});
  await p.exposeFunction('__micClick', () => clicksOnMic++);
  await p.evaluate(() => document.addEventListener('click', (e) => e.target.closest?.('.talk-btn') && window.__micClick(), true));

  // 3 tur, hiç dokunmadan: dinleme kendiliğinden başlar → konuş (düzey yüksek) → sus → gönderilir
  for (let i = 0; i < 3; i++) {
    await p.waitForSelector('.talk-btn.on', { timeout: 15000 });
    if (i === 0) await p.screenshot({ path: SHOT + 'listening.png' });
    await p.waitForTimeout(500); // gürültü ölçümü
    await p.evaluate(() => (window.__level = 0.2)); await p.waitForTimeout(900);
    await p.evaluate(() => (window.__level = 0.001));
    await p.waitForFunction((n) => document.querySelectorAll('.msg.me').length >= n, i + 1, { timeout: 10000 });
    await p.waitForFunction((n) => document.querySelectorAll('.msg.ai').length >= n, i + 2, { timeout: 10000 });
  }
  await p.waitForSelector('.talk-btn.on', { timeout: 15000 });
  const me = await p.locator('.msg.me .bubble').allTextContents();
  console.log('hands-free turns:', me.length, me.join(' | '), '| ai turns', turn, '| mic clicks', clicksOnMic);
  if (me.length !== 3 || clicksOnMic !== 0) fail('hands-free loop');
  if (!systems[0].includes('FREE PRACTICE MODE') || !systems[0].includes('food, cooking') || !systems[0].includes('Yemek hakkında')) fail('free system prompt');
  await p.screenshot({ path: SHOT + 'chat.png' });

  // Hiç konuşmazsa ~9 sn sonra durur, kendiliğinden yeniden başlamaz
  const tBefore = transcribes;
  await p.waitForSelector('.talk .hint', { timeout: 14000 });
  if (transcribes - tBefore > 6) fail('silence sent to whisper');
  const hint = await p.locator('.talk .hint').textContent();
  await p.waitForTimeout(1500);
  const restarted = await p.locator('.talk-btn.on').count();
  console.log('no speech:', hint, '| restarted', restarted, '| transcribes', transcribes);
  if (restarted || !/dokun/.test(hint)) fail('no-speech stop');

  // Dokununca yine sessizlikle biter (düğmeye ikinci kez basmadan)
  await p.locator('.talk-btn').click(); await p.waitForTimeout(600);
  await p.evaluate(() => (window.__level = 0.2)); await p.waitForTimeout(700);
  await p.evaluate(() => (window.__level = 0.001));
  await p.waitForFunction(() => document.querySelectorAll('.msg.me').length >= 4, null, { timeout: 10000 });

  // Yardım istenince dinleme bırakılır, yardım gelince yeniden dinler
  await p.waitForSelector('.talk-btn.on', { timeout: 15000 });
  await p.getByRole('button', { name: /İpucu/ }).click();
  await p.waitForSelector('.help-card', { timeout: 5000 });
  await p.waitForSelector('.talk-btn.on', { timeout: 8000 });
  console.log('help card:', await p.locator('.help-card').textContent());

  // Kapat → bir sonraki cevaptan sonra dinleme başlamaz
  await p.getByRole('button', { name: /Eller serbest/ }).click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Bitir', exact: true }).click();
  await p.waitForSelector('.fix-card', { timeout: 15000 });
  await p.screenshot({ path: SHOT + 'result.png', fullPage: true });
  console.log('result:', await p.locator('.bubble-say, .bird-say').first().textContent().catch(() => '-'), '|', await p.locator('.fix-card .now').first().textContent());
  if (await p.getByRole('button', { name: /İkinci tur/ }).count()) fail('second round in chat');
  // İşe yarar ifadeler → "+ Tekrara": havuzda yoksa kelime kartı, varsa yeni kelime sırası
  const phr = await p.locator('.phrases .vocab-row').allTextContents();
  console.log('phrases:', phr.join(' | '));
  for (const b of await p.locator('.phrases .add-word').all()) await b.click();
  await p.waitForTimeout(300);
  const added = await p.locator('.phrases .add-word').allTextContents();
  const idb = (store, key) => p.evaluate(([store, key]) => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction(store).objectStore(store).get(key); t.onsuccess = () => r(t.result); }; }), [store, key]);
  const card = await idb('items', 'voc-hit-the-spot');
  const queue = await idb('meta', 'queue');
  console.log('added:', added.join(' / '), '| card:', JSON.stringify(card?.error), '| due set:', !!card?.card, '| queue head:', queue?.[0]);
  if (phr.length !== 2 || card?.error?.kind !== 'vocab' || card.error.quote !== 'tam ilaç gibi gelmek' || !card.card || queue?.[0] !== 'w-figure-out' || !/Tekrarda/.test(added[0]) || !/Yeni kelimelere/.test(added[1])) fail('add to review');
  const flTxt = await p.locator('.fluency-card').textContent().catch(() => '');
  console.log('fluency:', flTxt);
  if (!/Hız\d+ kelime\/dk/.test(flTxt) || !/Tur başına/.test(flTxt)) fail('fluency card');
  // Sohbet arkadaşı hafızası: sonuçta yeni notlar, seçim ekranında liste, sonraki sohbetin isteminde
  const rem = await p.locator('.remembered').textContent().catch(() => '');
  console.log('remembered:', rem, '| memory prompt has transcript:', memoryPrompts[0]?.includes('Learner: I love cooking pasta'));
  if (!/Loves cooking pasta/.test(rem) || !memoryPrompts[0]?.includes('Learner: I love cooking pasta')) fail('buddy memory update');
  await p.getByRole('button', { name: 'Devam' }).click(); await p.waitForTimeout(400);
  if (!(await p.getByRole('button', { name: 'Başla' }).count())) fail('back to picker');
  await p.getByRole('button', { name: /Seni hatırlıyorum: 2 not/ }).click();
  await p.locator('.buddy-memory [aria-label="Unut"]').nth(1).click(); await p.waitForTimeout(200);
  const memTxt = await p.locator('.buddy-memory').textContent();
  console.log('memory card:', memTxt.slice(0, 80));
  if (!/1 not/.test(memTxt)) fail('forget fact');
  await p.getByRole('button', { name: 'Başla' }).click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'Başla' }).click();
  await p.waitForSelector('.msg.ai', { timeout: 10000 });
  const sys2 = systems.at(-1);
  console.log('2nd chat memory section:', /WHAT YOU REMEMBER[\s\S]*Loves cooking pasta[\s\S]*earlier today \(food, cooking/.test(sys2), '| forgotten fact absent:', !sys2.includes('best soup'));
  if (!/WHAT YOU REMEMBER[\s\S]*Loves cooking pasta[\s\S]*earlier today \(food, cooking/.test(sys2) || sys2.includes('best soup')) fail('memory in prompt');
  await p.locator('.topbar .ghost').first().click(); await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/#/talk'); await p.waitForTimeout(600);
  const s = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get('settings'); t.onsuccess = () => r(t.result); }; }));
  const hist = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get('scenarioHistory'); t.onsuccess = () => r(t.result); }; }));
  console.log('handsFree saved:', s.handsFree, '| scenario history (chat not saved):', JSON.stringify(hist ?? null));
  if (s.handsFree !== false) fail('handsFree setting');
  if (hist && hist.some((h) => String(h.id).startsWith('FREE'))) fail('chat remembered as scenario');

  // Senaryo türü: katalogdan seçilen alan, tur sınırı yok
  await p.getByRole('button', { name: 'Senaryo' }).click();
  await p.getByRole('button', { name: 'Seyahat' }).click();
  await p.getByRole('button', { name: 'Başla' }).click(); await p.waitForTimeout(600);
  console.log('scene card:', (await p.locator('.scenario-card').textContent()).slice(0, 120));
  await p.getByRole('button', { name: 'Başla' }).click();
  await p.waitForSelector('.msg.ai', { timeout: 10000 });
  if (systems.at(-1).includes('FREE PRACTICE MODE') !== true) fail('scene free rules');

  console.log('errors:', errs);
  if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
