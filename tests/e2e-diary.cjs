// Günün 1 dakikası: ana ekran satırı → soru → kısa kayıt "biraz daha" → 1 dk kayıt → düzeltme, doğal hali, kaydı dinle,
// ilk kayıtla karşılaştır; hata kartı, akıcılık; ses yedeğe girmez ama yedek yüklenince silinmez; haftalık raporda ilk/son.
// Çalıştırma: npm run build && npx vite preview --port 4173 & node tests/e2e-diary.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const W = 'https://fake-worker.test';
const day = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const old = new Date(Date.parse(day) - 40 * 86400000).toISOString().slice(0, 10);
const mid = new Date(Date.parse(day) - 35 * 86400000).toISOString().slice(0, 10);
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, permissions: ['microphone'], acceptDownloads: true });
  await ctx.addInitScript(() => {
    window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 15);
    window.__played = 0; HTMLMediaElement.prototype.play = function () { window.__played++; setTimeout(() => this.onended && this.onended(), 50); return Promise.resolve(); };
  });
  const long = 'Today I go to the office early and I have a lot of meetings so I was very tired but in the evening I cook pasta with my wife and we watch a movie together';
  const says = [{ text: 'I was busy today.', words: [] }, { text: long, words: long.split(' ').map((w, i) => ({ word: w, start: i * 0.35, end: i * 0.35 + 0.3 })) }];
  let tn = 0; let prompt = '';
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname === '/api/transcribe') return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ...says[Math.min(tn++, 1)], noSpeech: 0.01 }) });
    if (url.pathname === '/api/chat') {
      prompt = req.postDataJSON().messages[0].content;
      const content = JSON.stringify({ corrections: [{ quote: 'Today I go to the office early', better: 'Today I went to the office early', whyTr: 'Bugün olanı anlatırken geçmiş zaman.', kind: 'grammar' }, { quote: 'I cook pasta with my wife', better: 'I cooked pasta with my wife', whyTr: 'Geçmiş zaman: cooked.', kind: 'grammar' }], natural: 'I went to the office early today and had back-to-back meetings, so I was exhausted. In the evening my wife and I made pasta and watched a movie.', goodTr: 'Günü sırayla, bağlaçlarla anlattın.' });
      return route.fulfill({ status: 200, headers: { ...h, 'x-provider': 'gemini' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    if (url.pathname === '/api/tts') return route.fulfill({ status: 503, headers: h, body: '{}' });
    return route.fulfill({ status: 200, headers: h, body: req.method() === 'GET' ? 'null' : '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
  const meta = (k) => p.evaluate((k) => new Promise((r) => { const q = indexedDB.open('englishbird'); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').get(k); t.onsuccess = () => r(t.result instanceof Blob ? 'blob:' + t.result.size : t.result); }; }), k);
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret'); await p.waitForTimeout(300);
  // 40 gün önceki ilk kayıt (ses hep kalmalı) + 35 gün önceki (30 günden eski: silinmeli)
  await p.evaluate(({ old, mid }) => new Promise((r) => {
    const q = indexedDB.open('englishbird');
    q.onsuccess = () => {
      const tx = q.result.transaction(['meta'], 'readwrite');
      const e = (d, w) => ({ day: d, at: d + 'T10:00:00Z', prompt: 'How was your day today?', transcript: 'I am fine.', words: w, sec: 20, wpm: 60, pauses: 3, corrections: [], natural: '', goodTr: '', audio: true });
      tx.objectStore('meta').put([e(old, 12), e(mid, 20)], 'diary');
      tx.objectStore('meta').put(new Blob([new Uint8Array(300)], { type: 'audio/webm' }), 'diaryAudio:' + old);
      tx.objectStore('meta').put(new Blob([new Uint8Array(300)], { type: 'audio/webm' }), 'diaryAudio:' + mid);
      tx.oncomplete = r;
    };
  }), { old, mid });

  await p.goto('http://localhost:4173/'); await p.waitForTimeout(900);
  const line0 = await p.locator('.diary-line').textContent();
  await p.locator('.diary-line').click(); await p.waitForTimeout(500);
  const q1 = await p.locator('.diary-q').textContent();
  await p.getByRole('button', { name: 'Başka soru' }).click();
  const q2 = await p.locator('.diary-q').textContent();
  console.log('home line:', line0, '| prompt:', q1, '→', q2);
  if (q1 === q2) fail('another prompt');
  const press = async () => { await p.locator('.talk-btn').click(); await p.waitForTimeout(900); await p.locator('.talk-btn').click(); await p.waitForTimeout(1500); };
  await press();
  if (!/Biraz daha/.test(await p.locator('.diary').textContent())) fail('short hint');
  await press();
  await p.waitForSelector('.diary-stats', { timeout: 10000 });
  const view = (await p.locator('.diary').innerText()).replace(/\n+/g, ' | ');
  console.log('result:', view.slice(0, 420));
  if (!/35 kelime/.test(view) || !/went to the office/.test(view) || !/Daha doğal/.test(view) || !/İlk kaydım/.test(view) || !/2 düzeltme/.test(view)) fail('result view');
  if (!prompt.includes(q2) || !prompt.includes('office')) fail('prompt');
  await p.getByRole('button', { name: /Kaydım/ }).click(); await p.waitForTimeout(200);
  await p.getByRole('button', { name: /İlk kaydım/ }).click(); await p.waitForTimeout(200);
  console.log('played:', await p.evaluate(() => window.__played));
  if ((await p.evaluate(() => window.__played)) < 2) fail('playback');
  await p.locator('.diary').screenshot({ path: require('os').tmpdir() + '/diary.png' });
  const diary = await meta('diary');
  const audioToday = await meta('diaryAudio:' + day); const audioOld = await meta('diaryAudio:' + old); const audioMid = await meta('diaryAudio:' + mid);
  const fl = await meta('fluency');
  console.log('entries:', diary.length, diary.at(-1).wpm, '| audio today/old/mid:', audioToday, audioOld, audioMid, '| fluency:', fl?.map((f) => f.source).join(','));
  if (diary.length !== 3 || !String(audioToday).startsWith('blob:') || !String(audioOld).startsWith('blob:') || audioMid !== undefined || fl?.[0]?.source !== 'diary') fail('saved data');
  await p.getByRole('button', { name: 'Tamam' }).click(); await p.waitForTimeout(800);
  console.log('home line after:', await p.locator('.diary-line').textContent(), await p.locator('.diary-line.done').count());
  if (!(await p.locator('.diary-line.done').count())) fail('home done mark');

  // Yedek: ses dosyada yok; yedek yüklenince cihazdaki ses kalır
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click(); await p.waitForTimeout(200);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Yedeği indir' }).click()]);
  const file = await dl.path(); const json = fs.readFileSync(file, 'utf8');
  console.log('backup has diary:', json.includes('"diary"'), '| has audio key:', json.includes('diaryAudio'));
  if (!json.includes('"diary"') || json.includes('diaryAudio')) fail('backup content');
  await p.locator('input[type=file]').setInputFiles(file); await p.waitForTimeout(2000);
  console.log('after restore audio:', await meta('diaryAudio:' + day));
  if (!String(await meta('diaryAudio:' + day)).startsWith('blob:')) fail('restore kept audio');

  // Haftalık rapor: ilk / son kayıt
  await p.goto('http://localhost:4173/#/week/0'); await p.waitForTimeout(1200);
  const vc = await p.locator('.voice-compare').innerText().catch(() => '');
  console.log('weekly compare:', vc.replace(/\n+/g, ' | '));
  if (!vc.includes('İlk kayıt') || !vc.includes(`${old.slice(8, 10)}.${old.slice(5, 7)}`) || !vc.includes(`${day.slice(8, 10)}.${day.slice(5, 7)}`)) fail('weekly compare');
  console.log('page errors:', errs);
  if (errs.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FAILED' : 'OK');
  await b.close();
})();
