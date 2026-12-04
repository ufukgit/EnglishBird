// Tonlama (perde eğrisi), vurgu ve ritim analizi. Kayıttan perde çıkarılır (YIN), Whisper'ın kelime zamanlarıyla
// hizalanır ve cümlenin beklenen tonlamasıyla karşılaştırılır. Model ses (iPhone seslendirmesi) kaydedilemediği için
// hedef eğri kurallarla üretilir: içerik kelimeleri vurgulu, odak son içerik kelimesinde, sonda düşüş (evet/hayır sorusunda yükseliş).
import type { TimedWord } from './voice';

// ---------------------------------------------------------------------------
// Cümle yapısı ve hedef

const FUNCTION = new Set(
  ('a an the to of and or at in on for from with by as if so but than then that this these those there here ' +
    'i me my we us our you your he him his she her it its they them their ' +
    'am is are was were be been being do does did have has had will would shall should can could may might must ' +
    "not no just very really some any what which who whom whose when where why how i'm it's i'd i'll you're we're they're don't can't won't isn't aren't didn't")
    .split(/\s+/)
    .filter(Boolean),
);
const AUX = /^(do|does|did|is|are|am|was|were|can|could|would|will|shall|should|have|has|had|may|might|must|isn't|aren't|don't|doesn't|didn't|can't|won't|wouldn't|couldn't|haven't|hasn't)$/;
const WH = /^(what|where|when|why|how|who|which|whose|whom)$/;

export const tokens = (text: string) =>
  text
    .replace(/[“”"]/g, '')
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ''))
    .filter(Boolean);
const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '');

export type SentenceType = 'yes-no' | 'wh' | 'statement';
export function sentenceType(text: string): SentenceType {
  // Son cümleye bak: "Hi! What can I get you?" → ne sorusu
  const parts = text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  const t = parts[parts.length - 1] ?? '';
  const first = norm(tokens(t)[0] ?? '');
  if (t.endsWith('?')) return AUX.test(first) ? 'yes-no' : WH.test(first) ? 'wh' : 'yes-no';
  return 'statement';
}

export interface TargetWord {
  w: string;
  content: boolean;
  focus: boolean;
  pauseAfter: boolean; // modelde virgül / nokta var
}

export function target(text: string): { words: TargetWord[]; final: 'rise' | 'fall'; type: SentenceType } {
  const raw = text.replace(/[“”"]/g, '').split(/\s+/).filter(Boolean);
  const words = raw
    .map((r) => ({ r, w: r.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '') }))
    .filter((x) => x.w)
    .map(({ r, w }) => ({ w, content: !FUNCTION.has(norm(w)), focus: false, pauseAfter: /[,.;:!?—–-]$/.test(r) }));
  // Odak: son içerik kelimesi (yoksa son kelime)
  let fi = -1;
  words.forEach((x, i) => x.content && (fi = i));
  if (fi < 0) fi = words.length - 1;
  if (words[fi]) words[fi].focus = true;
  const type = sentenceType(text);
  return { words, final: type === 'yes-no' ? 'rise' : 'fall', type };
}

// ---------------------------------------------------------------------------
// Perde çıkarma (YIN)

export interface Frame {
  t: number; // saniye
  f0: number | null;
  rms: number;
}

export function pitchTrack(x: Float32Array, sr: number, fmin = 70, fmax = 450): Frame[] {
  const W = Math.round(0.04 * sr);
  const H = Math.round(0.01 * sr);
  const tauMin = Math.max(2, Math.floor(sr / fmax));
  const tauMax = Math.ceil(sr / fmin);
  const d = new Float32Array(tauMax + 1);
  const out: Frame[] = [];
  let peak = 0;
  for (let s = 0; s + W + tauMax < x.length; s += H) {
    let e = 0;
    for (let j = 0; j < W; j++) e += x[s + j] * x[s + j];
    const rms = Math.sqrt(e / W);
    peak = Math.max(peak, rms);
    // fark fonksiyonu + birikimli ortalama ile normalleştirme
    let cum = 0;
    let best = -1;
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let j = 0; j < W; j++) {
        const v = x[s + j] - x[s + j + tau];
        sum += v * v;
      }
      cum += sum;
      d[tau] = cum > 0 ? (sum * tau) / cum : 1;
    }
    for (let tau = tauMin; tau < tauMax; tau++) {
      if (d[tau] < 0.15) {
        while (tau + 1 < tauMax && d[tau + 1] < d[tau]) tau++;
        best = tau;
        break;
      }
    }
    let f0: number | null = null;
    if (best > 0) {
      // parabolik yaklaşım
      const a = d[best - 1],
        b = d[best],
        c = d[best + 1] ?? b;
      const den = a - 2 * b + c;
      const shift = den !== 0 ? (0.5 * (a - c)) / den : 0;
      f0 = sr / (best + Math.max(-1, Math.min(1, shift)));
    }
    out.push({ t: (s + W / 2) / sr, f0, rms });
  }
  // sessiz kareleri at, sıçramaları temizle
  const gate = peak * 0.08;
  for (const f of out) if (f.rms < gate) f.f0 = null;
  return cleanOctaves(out);
}

function median(a: number[]) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function quantile(a: number[], q: number) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

function cleanOctaves(fr: Frame[]): Frame[] {
  const voiced = fr.filter((f) => f.f0).map((f) => f.f0!);
  const med = median(voiced);
  if (!isFinite(med)) return fr;
  for (const f of fr) {
    if (!f.f0) continue;
    const st = 12 * Math.log2(f.f0 / med);
    if (st > 9) f.f0 /= 2;
    else if (st < -9) f.f0 *= 2;
    if (Math.abs(12 * Math.log2(f.f0 / med)) > 9) f.f0 = null;
  }
  // tek kare boşlukları ve tek kare sesli parçaları ayıkla (5'li ortanca)
  const st = fr.map((f) => f.f0);
  return fr.map((f, i) => {
    if (!f.f0) return f;
    const win = st.slice(Math.max(0, i - 2), i + 3).filter((v): v is number => !!v);
    return win.length < 2 ? { ...f, f0: null } : { ...f, f0: median(win) };
  });
}

// ---------------------------------------------------------------------------
// Karşılaştırma

export interface ProsodyResult {
  ok: boolean; // analiz yapılabildi mi
  range: number; // yarım ton (p90 − p10)
  lively: 'flat' | 'ok' | 'lively';
  expectedFinal: 'rise' | 'fall';
  final: 'rise' | 'fall' | 'flat';
  finalOk: boolean;
  stressHit: number; // vurgulanan içerik kelimesi
  stressTotal: number;
  missedStress: string[]; // vurgulanması gerekip düz kalanlar
  pace: 'slow' | 'ok' | 'fast';
  paceRatio: number; // senin süren / model süre
  pauses: string[]; // "wondering | if" gibi gereksiz duraklar
  curve: { t: number; st: number }[]; // senin eğrin (yarım ton, kendi ortancana göre)
  targetCurve: { t: number; st: number }[];
  marks: { w: string; t0: number; t1: number; content: boolean; focus: boolean; hit: boolean | null }[];
  span: [number, number]; // konuşmanın başı-sonu (s)
}

/** Kelime dizilerini hizala (en uzun ortak altdizi): kullanıcı kelimesi → model kelimesi */
export function align(user: string[], model: string[]): (number | null)[] {
  const a = user.map(norm),
    b = model.map(norm);
  const L = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: (number | null)[] = new Array(a.length).fill(null);
  let i = 0,
    j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out[i] = j;
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  return out;
}

export function analyse(frames: Frame[], words: TimedWord[], modelText: string, modelMs: number | null): ProsodyResult {
  const tgt = target(modelText);
  const voiced = frames.filter((f) => f.f0);
  const empty: ProsodyResult = {
    ok: false,
    range: 0,
    lively: 'flat',
    expectedFinal: tgt.final,
    final: 'flat',
    finalOk: false,
    stressHit: 0,
    stressTotal: 0,
    missedStress: [],
    pace: 'ok',
    paceRatio: 1,
    pauses: [],
    curve: [],
    targetCurve: [],
    marks: [],
    span: [0, 0],
  };
  if (voiced.length < 15 || !words.length) return empty;
  const med = median(voiced.map((f) => f.f0!));
  const stOf = (f0: number) => 12 * Math.log2(f0 / med);
  const curve = voiced.map((f) => ({ t: f.t, st: +stOf(f.f0!).toFixed(2) }));
  const sts = curve.map((c) => c.st);
  const range = quantile(sts, 0.9) - quantile(sts, 0.1);

  const uw = words.map((w) => ({ ...w, word: w.word.trim() })).filter((w) => tokens(w.word).length);
  const map = align(
    uw.map((w) => tokens(w.word)[0]),
    tgt.words.map((w) => w.w),
  );
  const rmsMed = median(frames.filter((f) => f.rms > 0).map((f) => f.rms)) || 1e-6;
  // Kelime başına öne çıkma: perde + enerji
  const prom = uw.map((w) => {
    const inW = frames.filter((f) => f.t >= w.start && f.t <= w.end);
    const p = inW.filter((f) => f.f0).map((f) => stOf(f.f0!));
    const e = inW.map((f) => f.rms);
    const pitch = p.length ? quantile(p, 0.8) : NaN;
    const energy = e.length ? Math.log2(Math.max(...e) / rmsMed) : 0;
    return isFinite(pitch) ? pitch + energy * 1.5 : energy * 1.5;
  });
  const fnProm = uw.map((_, i) => i).filter((i) => map[i] != null && !tgt.words[map[i]!].content).map((i) => prom[i]);
  const base = fnProm.length >= 2 ? median(fnProm) : median(prom);
  const marks = uw.map((w, i) => {
    const m = map[i] != null ? tgt.words[map[i]!] : null;
    return { w: tokens(w.word)[0] ?? w.word, t0: w.start, t1: w.end, content: !!m?.content, focus: !!m?.focus, hit: m?.content ? prom[i] > base + 1 : null };
  });
  const contentMarks = marks.filter((m) => m.content);
  const stressHit = contentMarks.filter((m) => m.hit).length;

  // Son hareket: odak kelimesinden cümle sonuna
  const fIdx = marks.findIndex((m) => m.focus);
  const lastW = uw[uw.length - 1];
  const focusW = fIdx >= 0 ? uw[fIdx] : uw[Math.max(0, uw.length - 2)];
  const tail = curve.filter((c) => c.t >= lastW.start + (lastW.end - lastW.start) * 0.5 && c.t <= lastW.end + 0.25).map((c) => c.st);
  const head = curve.filter((c) => c.t >= focusW.start && c.t <= focusW.end).map((c) => c.st);
  let final: 'rise' | 'fall' | 'flat' = 'flat';
  if (tail.length >= 3 && head.length >= 2) {
    const diff = median(tail.slice(-Math.max(3, tail.length >> 1))) - (focusW === lastW ? median(head.slice(0, Math.max(2, head.length >> 1))) : quantile(head, 0.7));
    final = diff > 1.5 ? 'rise' : diff < -1.5 ? 'fall' : 'flat';
  }

  // Ritim: süre ve gereksiz duraklar
  const span: [number, number] = [uw[0].start, lastW.end];
  const userMs = (span[1] - span[0]) * 1000;
  const modelEst = modelMs && modelMs > 400 ? modelMs - 250 : (tgt.words.length / 165) * 60000;
  const paceRatio = +(userMs / Math.max(300, modelEst)).toFixed(2);
  const pauses: string[] = [];
  for (let i = 0; i + 1 < uw.length; i++) {
    const gap = uw[i + 1].start - uw[i].end;
    const m = map[i] != null ? tgt.words[map[i]!] : null;
    if (gap >= 0.45 && !m?.pauseAfter) pauses.push(`${tokens(uw[i].word)[0]} | ${tokens(uw[i + 1].word)[0]}`);
  }

  // Hedef eğri: kullanıcının kelime zamanlarına oturtulmuş biçimlendirilmiş tonlama
  const targetCurve: { t: number; st: number }[] = [];
  const hi = Math.max(3, Math.min(6, range * 0.6 || 3));
  marks.forEach((m, i) => {
    const mid = (m.t0 + m.t1) / 2;
    const decl = -0.25 * i;
    const lvl = m.focus ? hi + 1 : m.content ? hi * 0.6 : 0;
    targetCurve.push({ t: +mid.toFixed(3), st: +(lvl + decl).toFixed(2) });
  });
  targetCurve.push({ t: +(lastW.end + 0.05).toFixed(3), st: tgt.final === 'rise' ? hi + 2 : -hi });

  return {
    ok: true,
    range: +range.toFixed(1),
    lively: range < 3.5 ? 'flat' : range < 6 ? 'ok' : 'lively',
    expectedFinal: tgt.final,
    final,
    finalOk: final === tgt.final,
    stressHit,
    stressTotal: contentMarks.length,
    missedStress: contentMarks.filter((m) => !m.hit).map((m) => m.w),
    pace: paceRatio > 1.45 ? 'slow' : paceRatio < 0.7 ? 'fast' : 'ok',
    paceRatio,
    pauses: pauses.slice(0, 3),
    curve,
    targetCurve,
    marks,
    span,
  };
}

// ---------------------------------------------------------------------------
// Tarayıcı: kaydı 16 kHz tek kanala çevir

export async function decodeMono16k(blob: Blob): Promise<Float32Array | null> {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    void ctx.close();
    const off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    const r = await off.startRendering();
    return r.getChannelData(0);
  } catch {
    return null;
  }
}

export async function analyseRecording(audio: Blob | undefined, words: TimedWord[] | undefined, modelText: string, modelMs: number | null): Promise<ProsodyResult | null> {
  if (!audio || !words?.length) return null;
  const x = await decodeMono16k(audio);
  if (!x) return null;
  const r = analyse(pitchTrack(x, 16000), words, modelText, modelMs);
  return r.ok ? r : null;
}
