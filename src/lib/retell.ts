// "Anlat bakalım": dinlediğin/izlediğin şeyi 30–60 sn kendi cümlelerinle anlat.
// Yapay zekâ ana noktaları (anlattın / atladın), takıldığın yeri, en fazla 3 düzeltmeyi ve doğal bir anlatımı verir.
// Düzeltmeler hata kartı olur; konuşma akıcılık ölçümüne de eklenir.
import { sessionDay } from './day';
import { getMeta, setMeta } from './db';
import { saveCorrections } from './errors';
import { saveFluency, summarize, turnFluency } from './fluency';
import { chatJson } from './llm';
import type { Cefr } from './types';
import type { HeardResult } from './voice';

export interface SpeechFix {
  quote: string;
  better: string;
  whyTr: string;
  kind: string;
}

export interface RetellResult {
  points: { tr: string; covered: boolean }[];
  stuckTr: string;
  corrections: SpeechFix[];
  natural: string;
}

export interface RetellRecord {
  at: string;
  day: string;
  kind: 'listen' | 'clip';
  id: string;
  covered: number;
  total: number;
  words: number;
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

export async function evaluateRetell(o: { kind: 'listen' | 'clip'; title: string; lines: string[]; cefr: Cefr; heard: HeardResult }): Promise<RetellResult> {
  const prompt = `You are an English speaking coach for a Turkish learner (CEFR ${o.cefr}). The learner just ${o.kind === 'clip' ? 'watched a short film/TV scene' : 'listened to a short audio'} ("${o.title}") and then retold it in their own words, speaking for up to a minute.

Original:
${o.lines.join('\n')}

Learner's retelling (speech-to-text; [pause Ns] marks long silences):
${markPauses(o.heard)}

Rules
- points: the 3–5 essential points of the original (who / what happened / why / result), each in TURKISH, max 8 words. covered = the learner conveyed it, even with mistakes.
- stuckTr: if there are long pauses or the learner restarted/gave up, say in ONE Turkish sentence where and probably why (e.g. a missing word). Empty string if fluent.
- corrections: at most 3, priority: meaning-breaking > unnatural phrasing > small grammar. quote = the learner's exact words. whyTr = one Turkish sentence. Ignore speech-to-text artefacts, fillers and pause marks.
- natural: how a fluent speaker would retell it, 3–5 sentences at about CEFR ${o.cefr}, staying close to what the learner tried to say.
- Never invent things the learner did not say.

Return ONLY JSON: {"points":[{"tr":"","covered":true}],"stuckTr":"","corrections":[{"quote":"","better":"","whyTr":"","kind":"grammar|vocab|naturalness"}],"natural":""}`;
  const r = await chatJson<Partial<RetellResult>>([{ role: 'user', content: prompt }], 'analysis', 1000);
  return {
    points: (Array.isArray(r.points) ? r.points : []).filter((p) => p && typeof p.tr === 'string' && p.tr).map((p) => ({ tr: p.tr, covered: !!p.covered })).slice(0, 6),
    stuckTr: typeof r.stuckTr === 'string' ? r.stuckTr.trim() : '',
    corrections: cleanFixes(r.corrections),
    natural: typeof r.natural === 'string' ? r.natural.trim() : '',
  };
}

/** Sonucu uygular: düzeltmeler hata kartı, akıcılık kaydı, geçmiş. Dönüş: eklenen hata kartı sayısı. */
export async function saveRetell(o: { kind: 'listen' | 'clip'; id: string; heard: HeardResult; result: RetellResult }): Promise<number> {
  const n = await saveCorrections(o.result.corrections);
  const fl = summarize('retell', [{ help: 0, fl: turnFluency(o.heard) }]);
  if (fl) await saveFluency(fl);
  const all = (await getMeta('retells')) ?? [];
  const rec: RetellRecord = {
    at: new Date().toISOString(),
    day: sessionDay(),
    kind: o.kind,
    id: o.id,
    covered: o.result.points.filter((p) => p.covered).length,
    total: o.result.points.length,
    words: wordCount(o.heard.transcript),
  };
  await setMeta('retells', [...all, rec].slice(-200));
  return n;
}
