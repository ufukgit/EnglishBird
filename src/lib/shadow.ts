// Taklit (shadowing): kısa doğal cümleler — dinleme metinlerinin satırları ve günün kalıbının sahnesi.
// Dinle → hemen tekrar et → kelimeler, tonlama, vurgu ve ritim geri bildirimi.
import { getPattern } from './content';
import { getMeta, getSettings, setMeta } from './db';
import { sessionDay } from './day';
import { daysBetween, loadListening } from './listening';
import { sentenceType, tokens, type ProsodyResult, type SentenceType } from './prosody';
import type { Cefr } from './types';

export interface ShadowLine {
  text: string;
  cefr: Cefr;
  source: string; // LIS-… ya da kalıp id
}

export interface ShadowRecord {
  day: string;
  at: string;
  text: string;
  type: SentenceType;
  wordsOk: number; // 0..1
  tries: number;
  prosody?: { range: number; finalOk: boolean; stressHit: number; stressTotal: number; pace: 'slow' | 'ok' | 'fast'; pauses: number };
}

const LEVELS: Cefr[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** Taklide uygun satırlar: 5–14 kelime, tam cümle, sayı ve isim yığını değil. */
let shadowPool: ShadowLine[] | null = null;
async function SHADOW_POOL_LOAD(): Promise<ShadowLine[]> {
  if (shadowPool) return shadowPool;
  const seen = new Set<string>();
  const out: ShadowLine[] = [];
  for (const it of await loadListening())
    for (const l of it.lines) {
      const t = l.text.trim();
      const n = tokens(t).length;
      if (n < 5 || n > 14 || !/^[A-Z]/.test(t) || !/[.?!]$/.test(t) || /\d/.test(t) || seen.has(t)) continue;
      seen.add(t);
      out.push({ text: t, cefr: it.cefr, source: it.id });
    }
  return (shadowPool = out);
}

export async function shadowHistory(): Promise<ShadowRecord[]> {
  return (await getMeta('shadowHistory')) ?? [];
}

export async function saveShadow(r: ShadowRecord) {
  await setMeta('shadowHistory', [...(await shadowHistory()), r].slice(-500));
}

/**
 * Bir set: 1 kalıp cümlesi (varsa), 1 evet/hayır sorusu, 1 ne/nerede sorusu, gerisi bildirme.
 * Sonda yükselişte zorlanıyorsan iki evet/hayır sorusu gelir.
 */
export async function pickShadow(n = 5, patternId?: string, moreQuestions = false): Promise<ShadowLine[]> {
  const st = await getSettings();
  const li = LEVELS.indexOf(st.level);
  const today = sessionDay();
  const recent = new Set((await shadowHistory()).filter((r) => daysBetween(r.day, today) < 10).map((r) => r.text));
  const SHADOW_POOL = await SHADOW_POOL_LOAD();
  const fit = SHADOW_POOL.filter((x) => !recent.has(x.text) && Math.abs(LEVELS.indexOf(x.cefr) - li) <= 1);
  const pool = (fit.length >= n * 3 ? fit : SHADOW_POOL).map((x) => ({ x, r: Math.random() + (x.cefr === st.level ? 0 : 0.4) })).sort((a, b) => a.r - b.r).map((o) => o.x);
  const by = (t: SentenceType) => pool.filter((x) => sentenceType(x.text) === t);
  const out: ShadowLine[] = [];
  const p = patternId ? getPattern(patternId) : undefined;
  const pl = p?.miniScene.map((m) => m.line).find((l) => tokens(l).length >= 4 && tokens(l).length <= 16);
  if (pl) out.push({ text: pl, cefr: p!.cefr, source: p!.id });
  out.push(...by('yes-no').slice(0, moreQuestions ? 2 : 1));
  out.push(...by('wh').slice(0, 1));
  for (const x of by('statement')) {
    if (out.length >= n) break;
    out.push(x);
  }
  // Karıştır ama kalıp cümlesi başta kalsın
  const [head, ...rest] = out.slice(0, n);
  return pl ? [head, ...rest.sort(() => Math.random() - 0.5)] : out.slice(0, n).sort(() => Math.random() - 0.5);
}

export function toRecord(line: ShadowLine, wordsOk: number, tries: number, p: ProsodyResult | null): ShadowRecord {
  return {
    day: sessionDay(),
    at: new Date().toISOString(),
    text: line.text,
    type: sentenceType(line.text),
    wordsOk: +wordsOk.toFixed(2),
    tries,
    prosody: p ? { range: p.range, finalOk: p.finalOk, stressHit: p.stressHit, stressTotal: p.stressTotal, pace: p.pace, pauses: p.pauses.length } : undefined,
  };
}
