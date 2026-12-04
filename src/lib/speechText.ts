// Konuşma metni yardımcıları (saf fonksiyonlar): kelime sayısı, duraklama işaretleme, düzeltme temizleme.
import type { HeardResult } from './voice';

export interface SpeechFix {
  quote: string;
  better: string;
  whyTr: string;
  kind: string;
}

const PAUSE_S = 1.5;
export const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;

/** Whisper kelime zamanlarıyla uzun sessizlikleri metne işaretler: "the man [pause 2s] was…" */
export function markPauses(h: Pick<HeardResult, 'transcript' | 'words'>): string {
  const w = h.words ?? [];
  if (w.length < 2) return h.transcript.trim();
  let out = w[0].word.trim();
  for (let i = 1; i < w.length; i++) {
    const gap = w[i].start - w[i - 1].end;
    out += (gap > PAUSE_S ? ` [pause ${Math.round(gap)}s] ` : ' ') + w[i].word.trim();
  }
  return out;
}

/** En uzun duraklamadan önceki birkaç kelime (yapay zekâ yoksa / ek bilgi). */
export function longestPause(h: Pick<HeardResult, 'words'>): { before: string; sec: number } | null {
  const w = h.words ?? [];
  let best: { before: string; sec: number } | null = null;
  for (let i = 1; i < w.length; i++) {
    const gap = w[i].start - w[i - 1].end;
    if (gap > PAUSE_S && (!best || gap > best.sec))
      best = { before: w.slice(Math.max(0, i - 3), i).map((x) => x.word.trim()).join(' '), sec: Math.round(gap * 10) / 10 };
  }
  return best;
}

export const cleanFixes = (cs: unknown): SpeechFix[] =>
  (Array.isArray(cs) ? cs : [])
    .filter((c): c is SpeechFix => !!c && typeof c.quote === 'string' && typeof c.better === 'string' && !!c.quote && !!c.better)
    .map((c) => ({ quote: c.quote, better: c.better, whyTr: String(c.whyTr ?? ''), kind: String(c.kind ?? 'grammar') }))
    .slice(0, 3);

