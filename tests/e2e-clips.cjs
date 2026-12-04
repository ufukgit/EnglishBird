// Sahneler: transkript yapıştırarak kesit ekle → altyazısız izle → sorular → dikte → transkript → kayıtlar; zayıf yön "Gerçek konuşma".
// YouTube'a ağ yok: sahte YT.Player (zaman 10 kat hızlı akar), komutlar window.__yt'ye yazılır.
const { chromium, devices } = require('playwright');
const sessionDay = () => new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const TRANSCRIPT = `1:35
Where were you last night?
1:38
I told you, I was working late at the office.
1:42
JOEY: Working late? Your car was outside Monica's place.
1:47
Okay, fine. I was helping her move the couch.
1:52
Why didn't you just say that in the first place?
1:58
Because you get jealous about everything, that's why.`;

(async () => {
  const today = sessionDay();
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route(/youtube|ytimg|googlevideo/, (r) => r.abort());
  await ctx.addInitScript(() => {
    window.__yt = [];
    class Player {
      constructor(el, o) {
        this.o = o; this.t = o.playerVars.start || 0; this.state = -1; this.rate = 1; this.since = 0;
        el.className = 'fake-yt'; el.textContent = 'video ' + o.videoId;
        setTimeout(() => o.events.onReady && o.events.onReady({}), 50);
      }
      cur() { return this.state === 1 ? this.t + ((Date.now() - this.since) / 1000) * this.rate * 10 : this.t; }
      playVideo() { this.t = this.cur(); this.since = Date.now(); this.state = 1; window.__yt.push(['play', +this.t.toFixed(1), this.rate]); this.o.events.onStateChange({ data: 1 }); }
      pauseVideo() { this.t = this.cur(); this.state = 2; this.o.events.onStateChange({ data: 2 }); }
      seekTo(s) { this.t = s; this.since = Date.now(); window.__yt.push(['seek', s]); }
      setPlaybackRate(r) { this.rate = r; }
      getCurrentTime() { return this.cur(); }
      getDuration() { return window.__dur ?? 600; }
      getPlayerState() { return this.state; }
      destroy() {}
    }
    window.YT = { Player };
    window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 50);
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(900);

  await p.locator('.clips-btn').click();
  await p.waitForSelector('.clip-how');
  const scenes = await p.locator('.clip-how .word-chip').count();
  if (scenes < 4) throw new Error('sahne önerisi az: ' + scenes);
  const href = await p.locator('.clip-how .word-chip').first().getAttribute('href');
  if (!/youtube\.com\/results\?search_query=/.test(href)) throw new Error('arama bağlantısı yok');
  console.log('scenes', scenes);

  // Ekle: Worker yok → transkript alanı açık
  await p.getByRole('button', { name: /Sahne ekle/ }).click();
  await p.locator('.clip-form input').first().fill('https://youtu.be/abcdefghijk?t=95');
  await p.waitForTimeout(200);
  const startVal = await p.locator('.clip-times input').first().inputValue();
  if (startVal !== '1:35') throw new Error('başlangıç bağlantıdan alınmadı: ' + startVal);
  await p.locator('.clip-times input').nth(1).fill('2:05');
  await p.locator('.clip-transcript-box').fill(TRANSCRIPT);
  await p.getByRole('button', { name: 'Hazırla' }).click();

  // İzle
  await p.getByRole('button', { name: 'İzle', exact: true }).waitFor();
  await p.waitForSelector('.fake-yt');
  if (!(await p.locator('.yt-subcover').count())) throw new Error('altyazı bandı yok');
  await p.getByRole('button', { name: 'İzle', exact: true }).click();
  await p.waitForSelector('.q-card', { timeout: 15000 });
  const plays = await p.evaluate(() => window.__yt);
  if (!plays.some((x) => x[0] === 'seek' && x[1] === 95)) throw new Error('kesit başından oynamadı ' + JSON.stringify(plays));
  console.log('watched');

  // Sorular: boşluğu transkriptten doldur
  const lines = TRANSCRIPT.split('\n').filter((l) => !/^\d+:\d+$/.test(l)).map((l) => l.replace(/^JOEY: /, ''));
  const nq = await p.locator('.q-card').count();
  for (let i = 0; i < nq; i++) {
    const card = p.locator('.q-card').nth(i);
    const gap = (await card.locator('.q-text').innerText()).match(/“(.+)”/)[1];
    const opts = await card.locator('.opt').allInnerTexts();
    const idx = opts.findIndex((o) => lines.includes(gap.replace('___', o)));
    if (idx < 0) throw new Error('doğru seçenek bulunamadı: ' + gap);
    await card.locator('.opt').nth(idx).click();
  }
  if ((await p.locator('.opt.right').count()) !== nq) throw new Error('doğrular işaretlenmedi');
  console.log('questions', nq);
  await p.getByRole('button', { name: 'Devam' }).click();

  // Dikte: satır kendi aralığında oynar
  await p.evaluate(() => (window.__yt.length = 0));
  await p.getByRole('button', { name: 'Satırı izle' }).click();
  await p.waitForTimeout(1500);
  const seek = (await p.evaluate(() => window.__yt)).find((x) => x[0] === 'seek');
  if (!seek || seek[1] <= 95) throw new Error('dikte satırı aralığı yok ' + JSON.stringify(seek));
  await p.locator('.write-box').fill('I was working late');
  await p.getByRole('button', { name: 'Kontrol et' }).click();
  const fb = await p.locator('.feedback').innerText();
  console.log('dictation', fb.split('\n')[0], 'seek', seek[1]);
  await p.getByRole('button', { name: 'Devam' }).click();

  // Transkript
  await p.waitForSelector('.clip-transcript');
  const tl = await p.locator('.clip-transcript .t-line').count();
  if (tl !== 6) throw new Error('transkript satırı ' + tl);
  await p.evaluate(() => (window.__yt.length = 0));
  await p.locator('.clip-transcript .t-line').nth(3).click();
  await p.waitForTimeout(300);
  const s3 = (await p.evaluate(() => window.__yt)).find((x) => x[0] === 'seek');
  if (!s3 || Math.abs(s3[1] - 106.6) > 0.01) throw new Error('satıra dokununca doğru yerden oynamadı ' + JSON.stringify(s3));
  await p.getByRole('button', { name: 'Devam' }).click();
  await p.waitForSelector('.stats');
  console.log('summary', (await p.locator('.stats').innerText()).replace(/\n/g, ' '));

  const st = await p.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('englishbird');
    r.onsuccess = () => {
      const tx = r.result.transaction(['meta', 'sessions']);
      const out = {};
      tx.objectStore('meta').get('clips').onsuccess = (e) => (out.clips = e.target.result);
      tx.objectStore('meta').get('listenHistory').onsuccess = (e) => (out.lh = e.target.result);
      tx.objectStore('sessions').getAll().onsuccess = (e) => (out.sessions = e.target.result);
      tx.oncomplete = () => res(out);
    };
  }));
  const c = st.clips[0];
  if (st.clips.length !== 1 || c.practiced !== 1 || !c.due || c.due <= today) throw new Error('kesit kaydı ' + JSON.stringify(c));
  if (c.lines.length !== 6 || c.start !== 95 || c.end !== 125 || c.source !== 'transcript') throw new Error('kesit alanları ' + JSON.stringify(c));
  const lr = st.lh.filter((r) => r.src === 'clip');
  if (lr.length !== 1 || lr[0].qFirst !== nq) throw new Error('dinleme kaydı ' + JSON.stringify(lr));
  if (st.sessions.filter((s) => s.kind === 'clip').length !== 1) throw new Error('oturum kaydı yok');
  console.log('records ok, due', c.due);

  // Kütüphane listesi
  await p.getByRole('button', { name: 'Tamam' }).click();
  await p.waitForSelector('.clip-item');
  console.log('library', (await p.locator('.clip-item').innerText()).replace(/\n/g, ' '));

  // Zayıf yön: 3 sahnede düşük ilk izleme doğruluğu
  const extra = [1, 2, 3].map((i) => ({ id: 'CLIP-x' + i, day: today, at: new Date().toISOString(), cefr: 'B2', domain: 'social', rate: 1, listens: 2, qFirst: 0, qTotal: 3, dictWords: 10, dictMissed: 6, reasons: { speed: 4 }, missed: ['gonna'], src: 'clip' }));
  await p.evaluate((x) => new Promise((res) => {
    const r = indexedDB.open('englishbird');
    r.onsuccess = () => {
      const tx = r.result.transaction(['meta'], 'readwrite');
      const st = tx.objectStore('meta');
      st.get('listenHistory').onsuccess = (e) => st.put([...(e.target.result || []), ...x], 'listenHistory');
      st.delete('focus');
      tx.oncomplete = res;
    };
  }), extra);
  await p.goto('http://localhost:4173/#/report'); await p.waitForTimeout(900);
  const rep = await p.locator('main').innerText();
  if (!/Gerçek konuşma \(dizi\/film\)/.test(rep)) throw new Error('raporda gerçek konuşma zayıflığı yok');
  if (/Dinleme: (Sosyal|social)/i.test(rep)) throw new Error('kesitler alan istatistiğine girmiş');
  console.log('report weakness ok');

  console.log('errors:', errs);
  if (errs.length) process.exit(1);
  console.log('OK');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
