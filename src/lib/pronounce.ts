// Telaffuz değerlendirmesi ve cümle karşılaştırması.
// Whisper yanlış telaffuzu doğru kelimeye çevirdiği için telaffuz, sesin kendisi üzerinden
// (Worker → Gemini) değerlendirilir. Eksik/fazla kelimeler ise yazıya dökülmüş metinden bulunur.
import { trackFailure, trackGemini } from './usage';
import { getMeta, getSettings, setMeta } from './db';
import { normalize, stem } from './match';

export interface PronProblem {
  word: string;
  heard: string;
  correct: string;
  ipa: string;
  tipTr: string;
}

export interface PronResult {
  score: number;
  problems: PronProblem[];
  missing: string[];
  extra: string[];
  summaryTr: string;
}

let enabled = true;
export function setPronunciationCheck(on: boolean) {
  enabled = on;
}

/** Kaydı 16 kHz mono WAV'a çevir (Gemini'nin kesin desteklediği biçim; dosya da küçülür) */
async function toWav16k(blob: Blob): Promise<Blob> {
  const buf = await blob.arrayBuffer();
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tmp = new Ctx();
  let decoded: AudioBuffer;
  try {
    decoded = await tmp.decodeAudioData(buf.slice(0));
  } finally {
    void tmp.close();
  }
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, t: string) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([out], { type: 'audio/wav' });
}

const ACCENT_NAME: Record<string, string> = { 'en-US': 'American', 'en-GB': 'British', 'en-AU': 'Australian', 'en-IN': 'Indian' };

/** Telaffuzu değerlendir. Worker/ayar yoksa ya da hata olursa null. */
export async function checkPronunciation(audio: Blob | undefined, target: string): Promise<PronResult | null> {
  if (!enabled || !audio || !target.trim()) return null;
  const s = await getSettings();
  if (!s.workerUrl || !s.secret) return null;
  try {
    let file: Blob = audio;
    try {
      file = await toWav16k(audio);
    } catch {
      /* çevrilemezse ham kayıt */
    }
    const form = new FormData();
    form.set('file', file, file.type === 'audio/wav' ? 'speech.wav' : 'speech.m4a');
    form.set('target', target.replace(/…/g, ' ').trim());
    form.set('accent', ACCENT_NAME[s.accent] ?? 'American');
    const res = await fetch(s.workerUrl.replace(/\/$/, '') + '/api/pronounce', {
      method: 'POST',
      headers: { authorization: `Bearer ${s.secret}` },
      body: form,
    });
    if (!res.ok) {
      trackFailure(((await res.json().catch(() => ({}))) as { details?: string[] }).details);
      return null;
    }
    const j = (await res.json()) as Partial<PronResult> & { provider?: string; fallback?: string };
    trackGemini(j.provider, j.fallback);
    const r: PronResult = {
      score: Number(j.score ?? 0),
      problems: (j.problems ?? []).filter((p) => p && p.word),
      missing: j.missing ?? [],
      extra: j.extra ?? [],
      summaryTr: j.summaryTr ?? '',
    };
    void rememberProblems(r.problems);
    return r;
  } catch {
    return null;
  }
}

/** Raporda göstermek için: en çok zorlandığın kelimelerin telaffuzu */
async function rememberProblems(problems: PronProblem[]) {
  if (!problems.length) return;
  const m = (await getMeta('pronIssues')) ?? {};
  for (const p of problems) {
    const k = p.word.toLowerCase();
    m[k] = { count: (m[k]?.count ?? 0) + 1, heard: p.heard, correct: p.correct, ipa: p.ipa, at: new Date().toISOString() };
  }
  await setMeta('pronIssues', m);
}

// ---------------------------------------------------------------------------
// Cümle karşılaştırması: örnek cümleye göre eksik ve fazla kelimeler

export interface SentenceDiff {
  missing: string[]; // örnekte olup senin söylemediğin
  extra: string[]; // söyleyip örnekte olmayan
}

export function diffSentence(heard: string, model: string): SentenceDiff {
  const h = normalize(heard);
  const m = normalize(model);
  const used = new Array(h.length).fill(false);
  const missing: string[] = [];
  for (const w of m) {
    const i = h.findIndex((x, k) => !used[k] && stem(x) === stem(w));
    if (i === -1) missing.push(w);
    else used[i] = true;
  }
  const extra = h.filter((_, k) => !used[k]);
  // "please" gibi nezaket sözcükleri eksik sayılmasın
  const soft = new Set(['please', 'well', 'oh', 'hi', 'hey', 'um', 'uh', 'so', 'just', 'really', 'actually']);
  return { missing: missing.filter((w) => !soft.has(w)), extra: extra.filter((w) => !soft.has(w)) };
}
