// Uçtan uca: yeni alıştırma türleri, yapay zekâ üretimi/değerlendirmesi ve "öğrenene kadar" döngüsü (sahte Worker).
const { chromium, devices } = require('playwright');
const path = require('path');
const words = require(path.join(__dirname, '..', 'content', 'words.json'));
const SHOT = require('os').tmpdir() + '/dr-';
const W = 'https://fake-worker.test';

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  await ctx.addInitScript(() => {
    window.speechSynthesis.speak = (u) => setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 10);
  });
  const all = words.map((w) => w.text).join(' . ');
  let nodeSay = all, forceWrong = false, wrongDone = false;
  const calls = {};
  await ctx.route(W + '/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    let body = null; try { body = req.postDataJSON(); } catch {}
    const tag = url.pathname === '/api/chat' ? (body.messages[0].content.match(/practice material|Pattern:|honest|Taboo|actor|coach|natural versions|stuck/)?.[0] ?? 'other') : url.pathname;
    calls[tag] = (calls[tag] || 0) + 1;
    if (url.pathname === '/api/transcribe') {
      // ilk "Türkçeden söyle" cevabını bilerek yanlış ver: tekrar döngüsü tetiklensin
      let text = nodeSay;
      if (forceWrong) { text = 'I do not know'; forceWrong = false; }
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ text, noSpeech: 0.01 }) });
    }
    if (url.pathname === '/api/chat') {
      const p = body.messages[0].content;
      let content;
      if (p.includes('practice material') && p.includes('Items (id')) {
        const ids = [...p.matchAll(/^(w-[a-z0-9-]+) = /gm)].map((m) => m[1]);
        const items = {};
        for (const id of ids) {
          const t = words.find((w) => w.id === id).text;
          items[id] = { sayIt: [{ tr: `AI durumu: ${t} kullan`, en: `I need to use ${t} now.` }], examples: [`AI example with ${t}.`],
            natural: [{ good: `This is natural with ${t}.`, bad: `This are wrong with ${t}.`, whyTr: 'AI: özne-fiil uyumu.' }],
            collocation: [{ prompt: `I ___ ${t} every day.`, options: ['use', 'make', 'do'], answer: 'use', whyTr: 'AI eşdizim notu' }],
            errorHunt: [{ wrong: `Yesterday I ${t} go.`, right: `Yesterday I went for ${t}.`, whyTr: 'AI hata notu' }] };
        }
        content = JSON.stringify({ items });
      } else if (p.includes('Pattern:')) {
        content = JSON.stringify({ situations: [{ tr: 'AI: Toplantıda erken çıkmak istiyorsun', model: 'Is it okay if I leave a bit early?' }],
          translate: [{ tr: 'Pencereyi açsam olur mu?', en: 'Is it okay if I open the window?' }],
          gap: [{ a: 'You look tired.', b: 'Is it okay if I sit down for a minute?' }],
          errorHunt: [{ wrong: 'Is it okay if I will sit?', right: 'Is it okay if I sit?', whyTr: 'AI: if sonrası geniş zaman' }] });
      } else if (p.includes('honest')) content = JSON.stringify({ ok: true, usedTarget: true, better: 'A more natural version.', whyTr: 'AI: Güzel, sadece biraz daha doğal söyle.' });
      else if (p.includes('Taboo')) content = JSON.stringify({ guess: 'order', alternatives: ['bill'] });
      else if (body.stream) return route.fulfill({ status: 200, headers: { ...h, 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ reply: 'Hi! Done.', notes: { errors: [] }, done: true }) } }] })}\n\ndata: [DONE]\n\n` });
      else content = JSON.stringify({ goalAchieved: true, corrections: [], itemEvidence: [], patternSpontaneous: false, weakSpotsTr: [] });
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ choices: [{ message: { content } }] }) });
    }
    if (url.pathname === '/api/backup' && req.method() === 'GET') return route.fulfill({ status: 200, headers: h, body: 'null' });
    return route.fulfill({ status: 200, headers: h, body: '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:4173/#/library'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Ayarlar' }).click();
  await p.locator('.field input').nth(0).fill(W);
  await p.locator('.field input').nth(1).fill('secret');
  await p.waitForTimeout(300);
  await p.goto('http://localhost:4173/'); await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /Derin/ }).click();
  const seen = []; const shot = new Set();
  const press = async () => { const t = p.locator('.talk-btn').first(); const box = await t.boundingBox(); await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); await p.waitForTimeout(700); };
  for (let i = 0; i < 260; i++) {
    await p.waitForTimeout(120);
    if (await p.locator('.stats').count() || await p.getByRole('button', { name: 'Başla' }).count() || await p.locator('.chat-log').count()) break;
    const bub = (await p.locator('.step .bubble').count()) ? await p.locator('.step .bubble').first().textContent() : 'x';
    const retry = await p.locator('.round-tag').count();
    if (seen[seen.length - 1] !== bub + (retry ? '(R)' : '')) seen.push(bub + (retry ? '(R)' : ''));
    if (!shot.has(bub)) { shot.add(bub); await p.waitForTimeout(250); await p.screenshot({ path: SHOT + shot.size + '.png' }); }
    if (!wrongDone && bub === 'İngilizce söyle!' && !(await p.locator('.pill').count())) { forceWrong = true; wrongDone = true; }
    if (await p.locator('.talk-btn:not([disabled])').count()) { await press(); continue; }
    const opts = p.locator('.opt:not([disabled])');
    if (await opts.count() && !(await p.locator('.pattern-card').count())) { await opts.first().click(); await p.waitForTimeout(150); if (!shot.has(bub + 'fb')) { shot.add(bub + 'fb'); await p.screenshot({ path: SHOT + shot.size + '-fb.png' }); } }
    const dev = p.getByRole('button', { name: 'Devam' });
    if (await dev.count()) { if (!shot.has(bub + 'fb2')) { shot.add(bub + 'fb2'); await p.screenshot({ path: SHOT + shot.size + '-fb.png' }); } await dev.click(); }
  }
  console.log('sequence:', seen.join(' → '));
  console.log('calls:', JSON.stringify(calls));
  console.log('errors:', errs);
  await b.close();
})();
