// Akıcılık ölçümü: konuşmalardaki (senaryo, serbest sohbet) her turdan hız, uzunluk, duraklama ve yardım.
// Whisper kelime zamanları varsa gerçek konuşma aralığı ve uzun duraklamalar (>0,8 sn) ölçülür;
// yoksa (Safari) kayıt süresinden tahmin edilir ve duraklama sayılmaz.
import { getMeta, setMeta } from './db';
import { sessionDay } from './day';
import type { HeardResult } from './voice';

export interface TurnFluency {
  words: number;
  spanMs: number; // ilk kelimenin başından son kelimenin sonuna
  pauses: number | null; // uzun duraklama; null: ölçülemedi
  fillers: number; // um, uh, er…
}

export interface FluencyRecord {
  at: string;
  day: string;
  source: 'scenario' | 'chat' | 'scene' | 'retell' | 'diary';
  turns: number;
  words: number;
  spanMs: number; // hız için kullanılan turların toplamı
  rateWords: number; // hız için kullanılan turlardaki kelime
  pauses: number;
  pauseWords: number; // duraklama ölçülen turlardaki kelime
  fillers: number;
  helpTurns: number;
  longest: number; // en uzun tur (kelime)
}

export interface FluencyMetrics {
  n: number; // konuşma sayısı
  wpm: number | null; // dakikada kelime
  turnWords: number | null; // tur başına kelime
  pausesPer100: number | null; // 100 kelimede uzun duraklama
  helpRate: number | null; // yardım istenen turların oranı (0–1)
}

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const PAUSE_S = 0.8;
const FILLER = /\b(u+m+|u+h+|e+r+m*|h+m+|e+h+|a+h+)\b/gi;
const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;

export function turnFluency(h: Pick<HeardResult, 'transcript' | 'durationMs' | 'words'>): TurnFluency {
  const words = wordCount(h.transcript);
  const fillers = (h.transcript.match(FILLER) ?? []).length;
  const w = h.words ?? [];
  if (w.length >= 2) {
    let pauses = 0;
    for (let i = 1; i < w.length; i++) if (w[i].start - w[i - 1].end > PAUSE_S) pauses++;
    return { words, spanMs: Math.max(300, (w[w.length - 1].end - w[0].start) * 1000), pauses, fillers };
  }
  // Zaman yok: kaydın başı ve sonundaki sessizlik için pay bırak
  return { words, spanMs: Math.max(300, h.durationMs * 0.8 - 300), pauses: null, fillers };
}

export function summarize(source: FluencyRecord['source'], turns: { help: number; fl?: TurnFluency }[]): FluencyRecord | null {
  const ts = turns.filter((t) => t.fl && t.fl.words > 0);
  if (!ts.length) return null;
  // Çok kısa turlar ("Yes.", "Okay") hızı bozar: hız yalnız 3+ kelimelik turlardan
  const rated = ts.filter((t) => t.fl!.words >= 3);
  const timed = ts.filter((t) => t.fl!.pauses !== null);
  return {
    at: new Date().toISOString(),
    day: sessionDay(),
    source,
    turns: ts.length,
    words: ts.reduce((n, t) => n + t.fl!.words, 0),
    spanMs: Math.round(rated.reduce((n, t) => n + t.fl!.spanMs, 0)),
    rateWords: rated.reduce((n, t) => n + t.fl!.words, 0),
    pauses: timed.reduce((n, t) => n + (t.fl!.pauses ?? 0), 0),
    pauseWords: timed.reduce((n, t) => n + t.fl!.words, 0),
    fillers: ts.reduce((n, t) => n + t.fl!.fillers, 0),
    helpTurns: ts.filter((t) => t.help > 0).length,
    longest: Math.max(...ts.map((t) => t.fl!.words)),
  };
}

export function metrics(recs: FluencyRecord[]): FluencyMetrics {
  const sum = (f: (r: FluencyRecord) => number) => recs.reduce((n, r) => n + f(r), 0);
  const turns = sum((r) => r.turns);
  const span = sum((r) => r.spanMs);
  const pw = sum((r) => r.pauseWords);
  return {
    n: recs.length,
    wpm: span > 5000 ? Math.round(sum((r) => r.rateWords) / (span / 60000)) : null,
    turnWords: turns ? Math.round((sum((r) => r.words) / turns) * 10) / 10 : null,
    pausesPer100: pw >= 20 ? Math.round((sum((r) => r.pauses + r.fillers) / pw) * 1000) / 10 : null,
    helpRate: turns ? sum((r) => r.helpTurns) / turns : null,
  };
}

export async function fluencyHistory(): Promise<FluencyRecord[]> {
  return (await getMeta('fluency')) ?? [];
}

/** Kaydeder; dönüş: bu konuşmanın ölçüleri ve önceki 5 konuşmanın ortalaması (karşılaştırma için). */
export async function saveFluency(r: FluencyRecord): Promise<{ now: FluencyMetrics; before: FluencyMetrics }> {
  const all = await fluencyHistory();
  await setMeta('fluency', [...all, r].slice(-300));
  return { now: metrics([r]), before: metrics(all.slice(-5)) };
}

/** Haftalık eğilim: son `weeks` hafta (pazartesi anahtarlı), eskiden yeniye. */
export function weeklyTrend(recs: FluencyRecord[], lastMonday: string, weeks = 8): { key: string; m: FluencyMetrics }[] {
  return Array.from({ length: weeks }, (_, i) => {
    const key = addDays(lastMonday, (i - weeks + 1) * 7);
    const end = addDays(key, 6);
    return { key, m: metrics(recs.filter((r) => r.day >= key && r.day <= end)) };
  });
}
