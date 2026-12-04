// Telaffuz kampı: kayıtlı telaffuz sorunlarını (meta pronIssues) ses gruplarına ayırır ve en çok
// zorlandığın sesten başlayarak hedefli kelime + cümle alıştırması verir. Sorun yoksa Türk konuşucuların
// en sık zorlandığı seslerle başlar. Doğru söylenen kelimenin sayacı azalır (zayıf yön düzelir).
import { sessionDay } from './day';
import { getMeta, setMeta } from './db';

export type SoundKey = 'th' | 'dh' | 'wv' | 'ii' | 'final' | 'ae' | 'er';

export interface Sound {
  key: SoundKey;
  ipa: string;
  title: string; // kısa Türkçe ad
  tip: string; // ağız/dil konumu
  pair: [string, string]; // karşılaştırmalı dinleme
  words: string[];
  sentences: string[];
}

export const SOUNDS: Sound[] = [
  {
    key: 'th',
    ipa: 'θ',
    title: 'th (think)',
    tip: 'Dilinin ucunu üst dişlerinin ucuna değdir, aradan hava üfle. "t" ya da "s" deme; ses telleri çalışmaz.',
    pair: ['think', 'sink'],
    words: ['think', 'three', 'thank', 'month', 'mouth', 'both', 'health', 'nothing', 'Thursday', 'birthday'],
    sentences: ['I think it is Thursday the third.', 'Thanks for the birthday present.', 'Both of them thought about it for a month.'],
  },
  {
    key: 'wv',
    ipa: 'w / v',
    title: 'w ve v (west – vest)',
    tip: 'w: dişler dudağa değmez, dudaklarını "u" der gibi yuvarla ve aç. v: üst dişlerin alt dudağına değer.',
    pair: ['west', 'vest'],
    words: ['water', 'week', 'would', 'window', 'wait', 'very', 'video', 'view', 'wine', 'every'],
    sentences: ['We went to Venice last week.', 'Would you wait in the van?', 'Very well, I will watch the video.'],
  },
  {
    key: 'ii',
    ipa: 'ɪ / iː',
    title: 'kısa i / uzun iː (ship – sheep)',
    tip: 'Uzun iː: gülümser gibi gergin ve uzun. Kısa ɪ: gevşek ve kısa, "ı" ile "i" arası.',
    pair: ['ship', 'sheep'],
    words: ['ship', 'sheep', 'live', 'leave', 'sit', 'seat', 'fill', 'feel', 'it', 'eat'],
    sentences: ['Please sit in this seat.', 'I live here, but I will leave soon.', 'Feel free to fill it up.'],
  },
  {
    key: 'final',
    ipa: 'g / k',
    title: 'kelime sonu ünsüzler (bag – back)',
    tip: 'Kelimenin son sesini yutma, sertleştirme: bag ≠ back, dog ≠ dock. -ed ve -s eklerini de duyulur söyle.',
    pair: ['bag', 'back'],
    words: ['bag', 'dog', 'card', 'prize', 'asked', 'helped', 'world', 'friends', 'months', 'texts'],
    sentences: ['She asked her friends about the old world map.', 'I helped him find his bag and the dog.', 'He texts me twice a month.'],
  },
  {
    key: 'dh',
    ipa: 'ð',
    title: 'th (this)',
    tip: 'θ ile aynı yer ama ses telleri titreşir: dil dişlerin arasında, "d" deme. Boğazına dokun, titreşimi hisset.',
    pair: ['they', 'day'],
    words: ['this', 'that', 'they', 'there', 'mother', 'brother', 'weather', 'together', 'clothes', 'breathe'],
    sentences: ['They are over there with their mother.', 'This weather is better than that.', 'My brother and I go there together.'],
  },
  {
    key: 'ae',
    ipa: 'æ',
    title: 'æ (bad – bed)',
    tip: 'Ağzını "a" der gibi geniş aç ama "e" demeye çalış; çene aşağıda.',
    pair: ['bad', 'bed'],
    words: ['bad', 'man', 'cat', 'black', 'apple', 'family', 'happy', 'back', 'have', 'thanks'],
    sentences: ['That black cat sat on my hat.', 'The man had a bad back.', 'My family is happy.'],
  },
  {
    key: 'er',
    ipa: 'ɜː',
    title: 'ɜː (work – walk)',
    tip: 'Dudaklar düz ve gevşek, Türkçe "ö"ye yakın uzun bir ses; "o" gibi yuvarlama.',
    pair: ['work', 'walk'],
    words: ['work', 'word', 'bird', 'first', 'girl', 'learn', 'world', 'early', 'turn', 'shirt'],
    sentences: ['The early bird catches the worm.', 'I learn new words at work.', 'Turn left at the first street.'],
  },
];

export const soundByKey = (k: string) => SOUNDS.find((s) => s.key === k);

type Issue = { count: number; heard: string; correct: string; ipa: string; at: string };

const CONS = /[bcdfgkpqstvxz]$/;

/** Kayıtlı bir sorunu ses grubuna yerleştirir (IPA ipucu + yazım + duyulan biçim). */
export function soundOf(word: string, v: Pick<Issue, 'heard' | 'correct' | 'ipa'>): SoundKey | null {
  const w = word.toLowerCase();
  const heard = (v.heard ?? '').toLowerCase();
  const hint = `${v.ipa ?? ''} ${v.correct ?? ''}`;
  if (/th/.test(w)) return /ð/.test(hint) || /^th(e|is|at|ey|ere|ose|en|ough|an)\b/.test(w) || /(ther|the)$/.test(w) ? 'dh' : 'th';
  if ((/w/.test(w) && /v/.test(heard)) || (/v/.test(w) && /w/.test(heard) && !/v/.test(heard))) return 'wv';
  if (/^w|wh/.test(w) && /[wv]/.test(hint)) return 'wv';
  // Son ünsüz yutulmuş ya da sertleşmiş: "asked" → "ask", "bag" → "bak"
  const h = heard.replace(/[^a-z]/g, '');
  if (CONS.test(w) && h && h !== w && ((w.startsWith(h) && h.length >= 2) || (h.length === w.length && h.slice(0, -1) === w.slice(0, -1)))) return 'final';
  if (/iː|ɪ/.test(hint) && /(ee|ea|i)/.test(w)) return 'ii';
  if (/æ/.test(hint)) return 'ae';
  if (/ɜ/.test(hint) || /(ir|ur|or|ear)(k|d|l|n|t|s)/.test(w)) return 'er';
  return null;
}

export interface CampGroup {
  sound: Sound;
  count: number; // kayıtlı sorun sayısı (toplam)
  mine: string[]; // bu sese düşen kendi kelimelerin (en çok zorlanılan önce)
}

const DEFAULT_ORDER: SoundKey[] = ['th', 'wv', 'ii', 'final', 'dh', 'ae', 'er'];

/** Ses grupları, en çok zorlandığından başlayarak; kayıt yoksa varsayılan sıra. */
export async function campGroups(): Promise<CampGroup[]> {
  const issues = Object.entries(((await getMeta('pronIssues')) ?? {}) as Record<string, Issue>).filter(([, v]) => v.count > 0);
  const groups = new Map<SoundKey, CampGroup>(SOUNDS.map((s) => [s.key, { sound: s, count: 0, mine: [] }]));
  for (const [w, v] of issues.sort((a, b) => b[1].count - a[1].count)) {
    const k = soundOf(w, v);
    if (!k) continue;
    const g = groups.get(k)!;
    g.count += v.count;
    if (!w.includes(' ') && g.mine.length < 6) g.mine.push(w);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || DEFAULT_ORDER.indexOf(a.sound.key) - DEFAULT_ORDER.indexOf(b.sound.key));
}

/** Bir turun alıştırmaları: önce kendi kelimelerin (en fazla 3), sonra grubun kelimeleri; toplam 6 kelime + 2 cümle. */
export function campItems(g: CampGroup, shuffleSeed = Date.now()): string[] {
  const own = g.mine.slice(0, 3);
  const rest = g.sound.words.filter((w) => !own.includes(w.toLowerCase()));
  const rot = shuffleSeed % rest.length;
  const words = [...own, ...rest.slice(rot), ...rest.slice(0, rot)].slice(0, 6);
  const srot = shuffleSeed % g.sound.sentences.length;
  const sents = [...g.sound.sentences.slice(srot), ...g.sound.sentences.slice(0, srot)].slice(0, 2);
  return [...words, ...sents];
}

export interface CampRecord {
  day: string;
  at: string;
  sound: SoundKey;
  total: number;
  ok: number;
}

/** Tur sonucu: kayıt + doğru söylenen kendi kelimelerinin sorun sayacı azalır (0 olunca silinir). */
export async function saveCamp(sound: SoundKey, results: { text: string; ok: boolean }[]) {
  const all = (await getMeta('pronCamp')) ?? [];
  await setMeta('pronCamp', [...all, { day: sessionDay(), at: new Date().toISOString(), sound, total: results.length, ok: results.filter((r) => r.ok).length }].slice(-200));
  const m = { ...(((await getMeta('pronIssues')) ?? {}) as Record<string, Issue>) };
  let changed = false;
  for (const r of results) {
    const k = r.text.toLowerCase();
    if (!r.ok || !m[k]) continue;
    m[k] = { ...m[k], count: m[k].count - 1 };
    if (m[k].count <= 0) delete m[k];
    changed = true;
  }
  if (changed) await setMeta('pronIssues', m);
}

export async function campHistory(): Promise<CampRecord[]> {
  return (await getMeta('pronCamp')) ?? [];
}
