// Tonlama analizi: sentetik sesle (harmonikli dalga, bilinen perde eğrisi) doğrulama.
import { analyse, pitchTrack, target } from '../src/lib/prosody';

const SR = 16000;
type Seg = { w: string; dur: number; f0: number | [number, number]; amp?: number; gap?: number };
function synth(segs: Seg[]) {
  const total = segs.reduce((n, s) => n + s.dur + (s.gap ?? 0.04), 0.2);
  const x = new Float32Array(Math.ceil(total * SR));
  const words: { word: string; start: number; end: number }[] = [];
  let t = 0.1, ph = 0;
  for (const s of segs) {
    const n = Math.round(s.dur * SR), i0 = Math.round(t * SR);
    for (let i = 0; i < n; i++) {
      const f = Array.isArray(s.f0) ? s.f0[0] + ((s.f0[1] - s.f0[0]) * i) / n : s.f0;
      ph += (2 * Math.PI * f) / SR;
      const env = Math.min(1, i / 160, (n - i) / 160);
      let v = 0;
      for (let h = 1; h <= 6; h++) v += Math.sin(h * ph) / h;
      x[i0 + i] = 0.3 * (s.amp ?? 1) * env * v;
    }
    words.push({ word: ' ' + s.w, start: t, end: t + s.dur });
    t += s.dur + (s.gap ?? 0.04);
  }
  return { x, words };
}

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? '✓' : '✗'} ${name} ${info}`); };

// 1) Perde takibi: 120→200 Hz kayma
{
  const { x } = synth([{ w: 'aaa', dur: 1, f0: [120, 200] }]);
  const fr = pitchTrack(x, SR).filter((f) => f.f0);
  const first = fr.slice(2, 8).map((f) => f.f0!), last = fr.slice(-8, -2).map((f) => f.f0!);
  const avg = (a: number[]) => a.reduce((p, c) => p + c, 0) / a.length;
  check('yükselen perde izlenir', avg(first) < 135 && avg(last) > 180, `${avg(first).toFixed(0)}→${avg(last).toFixed(0)} Hz, ${fr.length} kare`);
}

// 2) Canlı, doğru vurgulu, düşen bildirme cümlesi
{
  const text = 'I would like a table for two.';
  const { x, words } = synth([
    { w: 'I', dur: 0.12, f0: 115 }, { w: 'would', dur: 0.16, f0: 112 }, { w: 'like', dur: 0.25, f0: 150, amp: 1.4 },
    { w: 'a', dur: 0.08, f0: 112 }, { w: 'table', dur: 0.3, f0: 155, amp: 1.4 }, { w: 'for', dur: 0.12, f0: 110 },
    { w: 'two.', dur: 0.4, f0: [170, 90], amp: 1.3 },
  ]);
  const r = analyse(pitchTrack(x, SR), words, text, 1600);
  check('bildirme: sonda düşüş', r.final === 'fall' && r.finalOk, `final=${r.final}`);
  check('bildirme: içerik kelimeleri vurgulu', r.stressHit === r.stressTotal && r.stressTotal === 3, `${r.stressHit}/${r.stressTotal} eksik=${r.missedStress}`);
  check('bildirme: canlı', r.lively !== 'flat', `range=${r.range}`);
  check('hedef eğri oluşur', r.targetCurve.length === words.length + 1);
}

// 3) Tekdüze okuma
{
  const text = 'I would like a table for two.';
  const { x, words } = synth(['I', 'would', 'like', 'a', 'table', 'for', 'two.'].map((w) => ({ w, dur: 0.2, f0: 120 })));
  const r = analyse(pitchTrack(x, SR), words, text, 1600);
  check('tekdüze: monoton bulunur', r.lively === 'flat', `range=${r.range}`);
  check('tekdüze: vurgu yok', r.stressHit === 0, `${r.stressHit}/${r.stressTotal}`);
  check('tekdüze: son düz', r.final === 'flat' && !r.finalOk);
}

// 4) Evet/hayır sorusu: sonda yükseliş
{
  const text = 'Do you have a table for two?';
  check('soru türü', target(text).type === 'yes-no' && target(text).final === 'rise');
  check('wh sorusu düşer', target('Where is the station?').final === 'fall');
  check('çok cümleli: son cümle', target('Hi! What can I get you?').type === 'wh' && target('Of course. Is that okay?').type === 'yes-no');
  const { x, words } = synth([
    { w: 'Do', dur: 0.12, f0: 120 }, { w: 'you', dur: 0.12, f0: 118 }, { w: 'have', dur: 0.2, f0: 135, amp: 1.3 },
    { w: 'a', dur: 0.08, f0: 115 }, { w: 'table', dur: 0.28, f0: 140, amp: 1.3 }, { w: 'for', dur: 0.1, f0: 115 }, { w: 'two?', dur: 0.4, f0: [130, 210], amp: 1.3 },
  ]);
  const r = analyse(pitchTrack(x, SR), words, text, 1500);
  check('soru: sonda yükseliş', r.final === 'rise' && r.finalOk, `final=${r.final}`);
}

// 5) Ritim: gereksiz duraklama ve yavaşlık
{
  const text = 'I was wondering if you could help me.';
  const segs: Seg[] = ['I', 'was', 'wondering', 'if', 'you', 'could', 'help', 'me.'].map((w, i) => ({ w, dur: 0.3, f0: 120 + (i % 3) * 15, gap: i === 2 ? 0.8 : 0.1 }));
  const { x, words } = synth(segs);
  const r = analyse(pitchTrack(x, SR), words, text, 1700);
  check('ritim: durak bulunur', r.pauses.includes('wondering | if'), JSON.stringify(r.pauses));
  check('ritim: yavaş', r.pace === 'slow', `oran=${r.paceRatio}`);
}

console.log(`${pass} / ${pass + fail}`);
if (fail) process.exit(1);
