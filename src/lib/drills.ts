// Alıştırma bankası: önceden yazılmış temel set + yapay zekânın her gün ürettiği taze malzeme.
// Aynı öğe her seferinde farklı bir cümle/durumla gelsin diye varyantlar sırayla döner.
import wordsTpl from '../../content/prompts/drills-words.md?raw';
import patternTpl from '../../content/prompts/drills-pattern.md?raw';
import judgeTpl from '../../content/prompts/judge.md?raw';
import guessTpl from '../../content/prompts/guess.md?raw';
import writeTpl from '../../content/prompts/write-judge.md?raw';
import { getPattern, getWord } from './content';
import { getDrillCache, getSettings, putDrillCache } from './db';
import { sessionDay } from './day';
import { chatJson, fill } from './llm';
import { workerConfigured } from './api';

export interface SayIt {
  tr: string;
  en: string;
}
export interface NaturalPair {
  good: string;
  bad: string;
  whyTr: string;
}
export interface Collocation {
  prompt: string;
  options: string[];
  answer: string;
  whyTr?: string;
}
export interface ErrorHunt {
  wrong: string;
  right: string;
  whyTr: string;
}

export interface WordDrills {
  sayIt: SayIt[];
  examples: string[];
  natural: NaturalPair[];
  collocation: Collocation[];
  errorHunt: ErrorHunt[];
}

export interface PatternDrills {
  situations: { tr: string; model: string }[];
  translate: { tr: string; en: string }[];
  gap: { a: string; b: string }[];
  errorHunt: ErrorHunt[];
}

// Temel alıştırma seti (~0,8 MB) açılışta yüklenmez: ilk oturumda ayrı parça olarak gelir.
let staticW: Promise<Record<string, Partial<WordDrills>>> | null = null;
let staticP: Promise<Record<string, Partial<PatternDrills>>> | null = null;
const STATIC_W = () => (staticW ??= import('../../content/drills.words.json').then((m) => m.default as Record<string, Partial<WordDrills>>));
const STATIC_P = () => (staticP ??= import('../../content/drills.patterns.json').then((m) => m.default as Record<string, Partial<PatternDrills>>));

const uniqBy = <T>(arr: T[], key: (x: T) => string) => {
  const seen = new Set<string>();
  return arr.filter((x) => {
    const k = key(x).toLowerCase().trim();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

// ---------------------------------------------------------------------------
// Okuma: temel + yapay zekâ (bellekte önbellekli)

const mem = new Map<string, WordDrills | PatternDrills>();

export async function wordDrills(id: string): Promise<WordDrills> {
  const cached = mem.get(id) as WordDrills | undefined;
  if (cached) return cached;
  const w = getWord(id);
  const st = (await STATIC_W())[id] ?? {};
  const ai = ((await getDrillCache(id))?.drills ?? {}) as Partial<WordDrills>;
  const d: WordDrills = {
    sayIt: uniqBy([...(w?.sayIt ?? []), ...(st.sayIt ?? []), ...(ai.sayIt ?? [])], (x) => x.tr),
    examples: uniqBy([...(w?.examples ?? []), ...(st.examples ?? []), ...(ai.examples ?? [])], (x) => x),
    natural: uniqBy([...(st.natural ?? []), ...(ai.natural ?? [])], (x) => x.good),
    collocation: uniqBy([...(st.collocation ?? []), ...(ai.collocation ?? [])], (x) => x.prompt).filter(
      (c) => c.options?.length >= 2 && c.options.includes(c.answer) && c.prompt.includes('___'),
    ),
    errorHunt: uniqBy([...(st.errorHunt ?? []), ...(ai.errorHunt ?? [])], (x) => x.wrong),
  };
  mem.set(id, d);
  return d;
}

export async function patternDrills(id: string): Promise<PatternDrills> {
  const cached = mem.get(id) as PatternDrills | undefined;
  if (cached) return cached;
  const p = getPattern(id);
  const st = (await STATIC_P())[id] ?? {};
  const ai = ((await getDrillCache(id))?.drills ?? {}) as Partial<PatternDrills>;
  const mini = p?.miniScene ?? [];
  const d: PatternDrills = {
    situations: uniqBy(
      // Örnek cevaplı temel set önce (aynı durumun cevapsız hali elenir)
      [...(st.situations ?? []), ...(p?.situations ?? []).map((tr) => ({ tr, model: '' })), ...(ai.situations ?? [])],
      (x) => x.tr,
    ),
    translate: uniqBy([...(st.translate ?? []), ...(ai.translate ?? [])], (x) => x.tr),
    gap: uniqBy([...(mini.length >= 2 ? [{ a: mini[0].line, b: mini[1].line }] : []), ...(st.gap ?? []), ...(ai.gap ?? [])], (x) => x.a),
    errorHunt: uniqBy(
      [
        ...(p ? [{ wrong: p.turkishMistake.wrong, right: p.turkishMistake.right, whyTr: p.turkishMistake.why }] : []),
        ...(st.errorHunt ?? []),
        ...(ai.errorHunt ?? []),
      ],
      (x) => x.wrong,
    ),
  };
  mem.set(id, d);
  return d;
}

/** n'inci varyant (her denemede bir sonrakine geçer) */
export function pick<T>(arr: T[], n: number): T | undefined {
  return arr.length ? arr[((n % arr.length) + arr.length) % arr.length] : undefined;
}

// ---------------------------------------------------------------------------
// Her gün taze malzeme: o günün kelimeleri ve kalıbı için yapay zekâ üretir, cihazda saklanır.

let inflight: Promise<void> | null = null;

export function ensureDailyDrills(wordIds: string[], patternId: string | null): Promise<void> {
  inflight ??= (async () => {
    try {
      if (!(await workerConfigured())) return;
      const today = sessionDay();
      const level = (await getSettings()).level;
      const need: string[] = [];
      for (const id of wordIds) if ((await getDrillCache(id))?.day !== today && getWord(id)) need.push(id);
      // 5'erli paketler: tek cevap çok uzamasın
      for (let i = 0; i < need.length; i += 5) {
        const batch = need.slice(i, i + 5);
        const items = batch.map((id) => `${id} = "${getWord(id)!.text}" — ${getWord(id)!.tr}`).join('\n');
        try {
          const r = await chatJson<{ items: Record<string, Partial<WordDrills>> }>(
            [{ role: 'user', content: fill(wordsTpl, { cefr: level, items }) }],
            'content',
            2200,
          );
          for (const id of batch) {
            const d = r.items?.[id];
            if (d) {
              await putDrillCache({ id, day: today, drills: d });
              mem.delete(id);
            }
          }
        } catch {
          /* bu paket olmadı: temel set yeter */
        }
      }
      if (patternId && (await getDrillCache(patternId))?.day !== today) {
        const p = getPattern(patternId);
        if (p) {
          try {
            const d = await chatJson<Partial<PatternDrills>>(
              [{ role: 'user', content: fill(patternTpl, { cefr: level, pattern: p.text, function: p.function, register: p.register }) }],
              'content',
              1500,
            );
            await putDrillCache({ id: patternId, day: today, drills: d });
            mem.delete(patternId);
          } catch {
            /* temel set yeter */
          }
        }
      }
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** En fazla ms kadar bekle (oturum açılışını bekletmemek için) */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | void> {
  return Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);
}

// ---------------------------------------------------------------------------
// Yapay zekâ değerlendirmesi

export interface Judgement {
  ok: boolean;
  usedTarget: boolean;
  better: string;
  whyTr: string;
}

export async function judge(task: string, target: string, sentence: string): Promise<Judgement | null> {
  if (!(await workerConfigured())) return null;
  try {
    const level = (await getSettings()).level;
    const r = await chatJson<Judgement>([{ role: 'user', content: fill(judgeTpl, { cefr: level, task, target, sentence }) }], 'content', 300);
    return { ok: !!r.ok, usedTarget: !!r.usedTarget, better: r.better ?? '', whyTr: r.whyTr ?? '' };
  } catch {
    return null;
  }
}

export async function guessWord(description: string): Promise<string[] | null> {
  if (!(await workerConfigured())) return null;
  try {
    const r = await chatJson<{ guess: string; alternatives?: string[] }>(
      [{ role: 'user', content: fill(guessTpl, { description }) }],
      'content',
      120,
    );
    return [r.guess, ...(r.alternatives ?? [])].filter(Boolean);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Yazılı cümle değerlendirmesi

export interface WriteJudgement extends Judgement {
  spelling: string[];
  mineTr: string; // yazdığının Türkçesi
  betterTr: string; // önerinin Türkçesi
  tag?: string; // hata türü (zayıf yön motoru için)
}

export async function judgeWriting(task: string, targets: string[], sentence: string): Promise<WriteJudgement | null> {
  if (!(await workerConfigured())) return null;
  try {
    const level = (await getSettings()).level;
    const r = await chatJson<WriteJudgement>(
      [{ role: 'user', content: fill(writeTpl, { cefr: level, task, targets: targets.map((t) => `"${t}"`).join(', '), sentence }) }],
      'content',
      450,
    );
    return {
      ok: !!r.ok,
      usedTarget: !!r.usedTarget,
      better: r.better ?? '',
      whyTr: r.whyTr ?? '',
      spelling: r.spelling ?? [],
      mineTr: r.mineTr ?? '',
      betterTr: r.betterTr ?? '',
    };
  } catch {
    return null;
  }
}
