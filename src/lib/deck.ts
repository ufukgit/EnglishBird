// Kartlar: çevrilebilir kelime ve kalıp kartları. Mevcut tekrar sistemine (FSRS öğeleri) dokunmaz;
// kendi destesi ve basit kutu (Leitner) takvimi vardır.
//
// Deste kendiliğinden büyür:
//  - ders: günlük oturumlarda öğrendiğin kelime ve kalıplar
//  - kendi: "+ Tekrara" ile eklediklerin
//  - sahne: kesitlerin kelimeleri + kesit metninde geçen kalıp ve öbekler
//  - dinleme: dinlediğin metinlerin zor kelimeleri + metinde geçen kalıp ve öbekler
//  - sohbet: konuşmalarda karşındakinin kullandığı ifadeler + geçen kalıp ve öbekler
//  - havuz: her gün uygulamanın kelime/kalıp havuzundan birkaç yeni kart (zamanla hepsi gelir)
import { getMeta, setMeta, allItems } from './db';
import { sessionDay } from './day';
import { getPattern, getWord, PATTERNS, WORDS } from './content';
import type { Cefr } from './types';

export type CardKind = 'word' | 'pattern';
export type CardSource = 'ders' | 'kendi' | 'sahne' | 'dinleme' | 'sohbet' | 'havuz';

export interface DeckCard {
  key: string; // normalleştirilmiş İngilizce
  kind: CardKind;
  en: string;
  tr: string; // boşsa çeviri bekliyor (gösterilmez)
  ex?: string; // örnek cümle
  note?: string; // kalıbın işlevi (ör. "kibar rica")
  src: CardSource;
  added: string; // gün
  box: number; // 0 yeni, 1–5
  due: string; // gün
  seen: number;
  ok: number;
}

export interface Deck {
  cards: Record<string, DeckCard>;
  poolDay?: string; // havuzdan son ekleme günü
  newToday?: { day: string; n: number }; // bugün ilk kez gösterilen kart sayısı
}

export const SOURCE_ICON: Record<CardSource, string> = { ders: '📘', kendi: '✏️', sahne: '🎬', dinleme: '🎧', sohbet: '💬', havuz: '🌱' };
export const SOURCE_TR: Record<CardSource, string> = { ders: 'Ders', kendi: 'Kendi', sahne: 'Sahne', dinleme: 'Dinleme', sohbet: 'Sohbet', havuz: 'Yeni' };

const INTERVALS = [0, 1, 3, 7, 16, 35]; // kutu → gün
export const NEW_PER_DAY = 15;
const POOL_WORDS_PER_DAY = 5;
const POOL_PATTERNS_PER_DAY = 2;
const LEVELS: Cefr[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const cardKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

export async function getDeck(): Promise<Deck> {
  return (await getMeta('deck')) ?? { cards: {} };
}

// ---------------------------------------------------------------------------
// Metinde geçen kalıp ve öbekleri bulma

interface Matcher {
  kind: CardKind;
  en: string;
  tr: string;
  note?: string;
  re: RegExp;
}

let matchers: Matcher[] | null = null;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "I'd rather… than…" → /\bi'd rather\b.*\bthan\b/ ; tek kelimelik çok genel parçalar alınmaz. */
function patternRegex(text: string): RegExp | null {
  const parts = text
    .replace(/\([^)]*\)/g, ' ')
    .split(/…|\.\.\./)
    .map(cardKey)
    .filter(Boolean);
  if (!parts.length || parts[0].split(' ').length < 2) return null;
  return new RegExp(parts.map((p) => `\\b${esc(p)}\\b`).join('.*'));
}

function getMatchers(): Matcher[] {
  if (matchers) return matchers;
  matchers = [];
  for (const p of PATTERNS) {
    const re = patternRegex(p.text);
    if (re) matchers.push({ kind: 'pattern', en: p.text, tr: p.tr, note: p.function, re });
  }
  // Öbekler (figure out, run out of…) ve B1+ kelimeler
  for (const w of WORDS) {
    if (w.kind !== 'chunk' && LEVELS.indexOf(w.cefr) < 2) continue;
    matchers.push({ kind: w.kind === 'chunk' ? 'pattern' : 'word', en: w.text, tr: w.tr, re: new RegExp(`\\b${esc(cardKey(w.text))}\\b`) });
  }
  return matchers;
}

/** Bir metindeki kalıp/öbek/kelime eşleşmeleri; örnek cümle olarak o satır. */
export function findInText(line: string): { kind: CardKind; en: string; tr: string; note?: string; ex: string }[] {
  const k = cardKey(line);
  if (!k) return [];
  return getMatchers()
    .filter((m) => m.re.test(k))
    .map((m) => ({ kind: m.kind, en: m.en, tr: m.tr, note: m.note, ex: line }));
}

// ---------------------------------------------------------------------------
// Ekleme

type NewCard = { kind: CardKind; en: string; tr: string; ex?: string; note?: string; src: CardSource };

function put(deck: Deck, c: NewCard, today: string): boolean {
  const key = cardKey(c.en);
  if (!key || key.length > 80) return false;
  const old = deck.cards[key];
  if (old) {
    // Çevirisi beklenen kart çeviriyi; örneksiz kart örneği kazanır
    let changed = false;
    if (!old.tr && c.tr) (old.tr = c.tr), (changed = true);
    if (!old.ex && c.ex) (old.ex = c.ex), (changed = true);
    return changed;
  }
  deck.cards[key] = { key, kind: c.kind, en: c.en.trim(), tr: c.tr.trim(), ex: c.ex?.trim() || undefined, note: c.note, src: c.src, added: today, box: 0, due: today, seen: 0, ok: 0 };
  return true;
}

/** Konuşma sonunda: karşındakinin ifadeleri ve konuşmada geçen kalıp/öbekler */
export async function addFromConversation(phrases: { en: string; tr: string; line?: string }[], aiLines: string[]) {
  const deck = await getDeck();
  const today = sessionDay();
  let n = 0;
  for (const p of phrases) if (put(deck, { kind: p.en.trim().includes(' ') ? 'pattern' : 'word', en: p.en, tr: p.tr, ex: p.line, src: 'sohbet' }, today)) n++;
  for (const l of aiLines) for (const m of findInText(l)) if (put(deck, { ...m, src: 'sohbet' }, today)) n++;
  if (n) await setMeta('deck', deck);
  return n;
}

/**
 * Desteyi kaynaklarla eşitler (Kartlar ekranı açılırken). Dönüş: güncel deste ve
 * Türkçesi bekleyen kelimeler (yapay zekâ ile çevrilebilir).
 */
export async function syncDeck(opts: { listening?: { id: string; lines: { text: string }[]; vocab: Record<string, string> }[] } = {}): Promise<Deck> {
  const deck = await getDeck();
  const today = sessionDay();
  let changed = false;
  const add = (c: NewCard) => {
    if (put(deck, c, today)) changed = true;
  };

  // Eski kalıp kartları (arkasında işlevi yazan) gerçek Türkçe karşılığını alır
  for (const p of PATTERNS) {
    const c = deck.cards[cardKey(p.text)];
    if (c && c.tr !== p.tr && (!c.tr || c.tr === p.function)) {
      c.tr = p.tr;
      c.note = p.function;
      changed = true;
    }
  }

  // ders + kendi: tekrar sistemindeki öğeler
  for (const it of await allItems()) {
    if (it.type === 'word' && (it.card || it.attempts.length)) {
      const w = getWord(it.id);
      if (w) add({ kind: w.kind === 'chunk' ? 'pattern' : 'word', en: w.text, tr: w.tr, ex: w.examples[0], src: 'ders' });
    } else if (it.type === 'pattern' && (it.card || it.attempts.length)) {
      const p = getPattern(it.id);
      if (p) add({ kind: 'pattern', en: p.text, tr: p.tr, note: p.function, ex: p.miniScene[0]?.line ?? p.variations[0], src: 'ders' });
    } else if (it.error?.kind === 'vocab') {
      add({ kind: it.error.better.includes(' ') ? 'pattern' : 'word', en: it.error.better, tr: it.error.quote, ex: it.error.whyTr || undefined, src: 'kendi' });
    }
  }

  // sahne: kesit kelimeleri + metinde geçenler
  for (const c of (await getMeta('clips')) ?? []) {
    for (const [en, tr] of Object.entries(c.vocab)) {
      const ex = c.lines.find((l) => cardKey(l.text).includes(cardKey(en)))?.text;
      add({ kind: en.trim().includes(' ') ? 'pattern' : 'word', en, tr, ex, src: 'sahne' });
    }
    for (const l of c.lines) for (const m of findInText(l.text)) add({ ...m, src: 'sahne' });
  }

  // dinleme: dinlediğin metinler (katalog verilirse)
  if (opts.listening) {
    const heard = new Set(((await getMeta('listenHistory')) ?? []).map((r) => r.id));
    const wordByKey = new Map(WORDS.map((w) => [cardKey(w.text), w]));
    for (const item of opts.listening) {
      if (!heard.has(item.id)) continue;
      for (const en of Object.keys(item.vocab)) {
        const w = wordByKey.get(cardKey(en));
        const ex = item.lines.find((l) => cardKey(l.text).includes(cardKey(en)))?.text;
        add({ kind: en.includes(' ') ? 'pattern' : 'word', en, tr: w?.tr ?? '', ex, src: 'dinleme' });
      }
      for (const l of item.lines) for (const m of findInText(l.text)) add({ ...m, src: 'dinleme' });
    }
  }

  // havuz: her gün birkaç yeni kelime ve kalıp (zamanla bütün havuz desteye girer)
  if (deck.poolDay !== today) {
    const have = new Set(Object.keys(deck.cards));
    const words = WORDS.filter((w) => !have.has(cardKey(w.text))).sort((a, b) => LEVELS.indexOf(a.cefr) - LEVELS.indexOf(b.cefr));
    const pats = PATTERNS.filter((p) => !have.has(cardKey(p.text))).sort((a, b) => LEVELS.indexOf(a.cefr) - LEVELS.indexOf(b.cefr));
    for (const w of words.slice(0, POOL_WORDS_PER_DAY)) add({ kind: w.kind === 'chunk' ? 'pattern' : 'word', en: w.text, tr: w.tr, ex: w.examples[0], src: 'havuz' });
    for (const p of pats.slice(0, POOL_PATTERNS_PER_DAY)) add({ kind: 'pattern', en: p.text, tr: p.tr, note: p.function, ex: p.miniScene[0]?.line ?? p.variations[0], src: 'havuz' });
    deck.poolDay = today;
    changed = true;
  }

  if (changed) await setMeta('deck', deck);
  return deck;
}

/** Kart müfredattaki bir kalıpsa onun bilgisi (Türk hatası için) */
export function patternOf(card: Pick<DeckCard, 'key' | 'kind'>) {
  if (card.kind !== 'pattern') return undefined;
  return PATTERNS.find((p) => cardKey(p.text) === card.key);
}

/** Türkçesi bekleyen kartlar (en fazla n) */
export function untranslated(deck: Deck, n = 40): DeckCard[] {
  return Object.values(deck.cards)
    .filter((c) => !c.tr)
    .slice(0, n);
}

export async function saveTranslations(tr: Record<string, string>) {
  const deck = await getDeck();
  let n = 0;
  for (const [en, t] of Object.entries(tr)) {
    const c = deck.cards[cardKey(en)];
    if (c && !c.tr && typeof t === 'string' && t.trim()) {
      c.tr = t.trim().slice(0, 80);
      n++;
    }
  }
  if (n) await setMeta('deck', deck);
  return n;
}

// ---------------------------------------------------------------------------
// Çalışma

export const isReady = (c: DeckCard) => !!c.tr;

/** Bugünkü kartlar: vadesi gelenler önce, sonra günlük sınıra kadar yeniler. */
export function todaysCards(deck: Deck, kind: CardKind | 'all' = 'all'): DeckCard[] {
  const today = sessionDay();
  const pool = Object.values(deck.cards).filter((c) => isReady(c) && (kind === 'all' || c.kind === kind));
  const due = pool.filter((c) => c.box > 0 && c.due <= today).sort((a, b) => a.due.localeCompare(b.due) || a.box - b.box);
  const shownNew = deck.newToday?.day === today ? deck.newToday.n : 0;
  const fresh = pool
    .filter((c) => c.box === 0)
    // Karşılaştıkların havuzdan önce; en yeniler önce
    .sort((a, b) => (a.src === 'havuz' ? 1 : 0) - (b.src === 'havuz' ? 1 : 0) || b.added.localeCompare(a.added))
    .slice(0, Math.max(0, NEW_PER_DAY - shownNew));
  return [...due, ...shuffle(fresh)];
}

/** Serbest çalışma: karışık kartlar (takvimi değiştirmez ama sonuç kaydedilir) */
export function practiceCards(deck: Deck, kind: CardKind | 'all' = 'all', n = 20): DeckCard[] {
  return shuffle(Object.values(deck.cards).filter((c) => isReady(c) && c.seen > 0 && (kind === 'all' || c.kind === kind))).slice(0, n);
}

export function counts(deck: Deck) {
  const today = sessionDay();
  const all = Object.values(deck.cards).filter(isReady);
  return {
    total: all.length,
    words: all.filter((c) => c.kind === 'word').length,
    patterns: all.filter((c) => c.kind === 'pattern').length,
    due: all.filter((c) => c.box > 0 && c.due <= today).length,
    fresh: all.filter((c) => c.box === 0).length,
    learned: all.filter((c) => c.box >= 3).length,
    addedToday: all.filter((c) => c.added === today).length,
  };
}

/** Sonucu kaydeder. Bildim: bir üst kutu; bilemedim: kutu 1, bugün yine. */
export async function grade(key: string, known: boolean, practice = false) {
  const deck = await getDeck();
  const c = deck.cards[key];
  if (!c) return;
  const today = sessionDay();
  if (c.box === 0) deck.newToday = { day: today, n: (deck.newToday?.day === today ? deck.newToday.n : 0) + 1 };
  c.seen++;
  if (known) c.ok++;
  if (!practice || c.box === 0) {
    c.box = known ? Math.min(5, Math.max(1, c.box + 1)) : 1;
    c.due = known ? addDays(today, INTERVALS[c.box]) : today;
  } else if (!known) {
    c.box = 1;
    c.due = today;
  }
  await setMeta('deck', deck);
}

function shuffle<T>(a: T[]): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}
