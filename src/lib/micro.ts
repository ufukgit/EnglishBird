// Mikro beceriler (kulak eğitimi): kısa seçmeli alıştırmalar.
// Ses ayrımı (minimal çiftler), sayılar, kısaltmalar / ek sesleri, hızlı konuşmada yutulan küçük kelimeler.
// Zayıf yön motoruyla bağlı: zayıf olduğun tür ve ses çifti daha sık gelir; dinlemede aksan zorluğu varsa farklı aksanlar.
import { getMeta, getSettings, setMeta } from './db';
import { sessionDay } from './day';
import { daysBetween } from './listening';
import type { Accent } from './voice';

export type MicroKind = 'pair' | 'number' | 'form' | 'gap';

export interface MicroItem {
  kind: MicroKind;
  key: string; // "pair:i-ii", "number:teens", "form:can", "gap"
  say: string; // seslendirilen
  options: string[];
  answer: number;
  prompt: string; // Türkçe kısa yönerge
  show?: string; // ekranda görünen cümle (boşluklu)
  explain: string; // cevaptan sonra
  contrast?: [string, string]; // "ikisini dinle"
  accent: Accent;
  rate: number;
}

export const MICRO_TR: Record<MicroKind, string> = { pair: 'Ses ayrımı', number: 'Sayılar', form: 'Kısaltmalar ve ekler', gap: 'Yutulan kelimeler' };

// ---------------------------------------------------------------------------
// Ses çiftleri (Türkçe konuşanların en çok karıştırdıkları)

export const PAIRS: Record<string, { tr: string; tip: string; words: [string, string][] }> = {
  'i-ii': {
    tr: 'kısa i / uzun iː (ship – sheep)',
    tip: 'Uzun iː gülümser gibi gergin ve uzun; kısa ɪ gevşek ve kısa, neredeyse "ı" ile "i" arası.',
    words: [['ship', 'sheep'], ['live', 'leave'], ['fill', 'feel'], ['sit', 'seat'], ['hit', 'heat'], ['bit', 'beat'], ['still', 'steal'], ['chip', 'cheap'], ['slip', 'sleep'], ['rich', 'reach'], ['it', 'eat'], ['fit', 'feet']],
  },
  'ae-e': {
    tr: 'æ / e (bad – bed)',
    tip: 'æ için ağzını "a" der gibi geniş aç ama "e" de; e daha kapalı.',
    words: [['bad', 'bed'], ['man', 'men'], ['sat', 'set'], ['had', 'head'], ['pan', 'pen'], ['sad', 'said'], ['bag', 'beg'], ['land', 'lend'], ['mat', 'met']],
  },
  'a-u': {
    tr: 'æ / ʌ (cat – cut)',
    tip: 'ʌ kısa ve ağız ortada, Türkçe "a"ya yakın; æ daha geniş ve "e"ye kayar.',
    words: [['cat', 'cut'], ['cap', 'cup'], ['bag', 'bug'], ['match', 'much'], ['ran', 'run'], ['hat', 'hut'], ['ankle', 'uncle']],
  },
  'th-t': {
    tr: 'θ / t (thin – tin)',
    tip: 'θ için dilinin ucu dişlerin arasından hafifçe çıkar ve hava üflenir; t\'de dil dişlerin arkasına vurur.',
    words: [['thin', 'tin'], ['three', 'tree'], ['thank', 'tank'], ['both', 'boat'], ['thought', 'taught'], ['path', 'pat'], ['faith', 'fate']],
  },
  'th-s': {
    tr: 'θ / s (think – sink)',
    tip: 'θ\'da dil dişlerin arasında, s\'de dişlerin arkasında; ikisi de ıslık değil üfleme.',
    words: [['think', 'sink'], ['thick', 'sick'], ['mouth', 'mouse'], ['worth', 'worse'], ['thumb', 'sum'], ['theme', 'seem']],
  },
  'dh-d': {
    tr: 'ð / d (they – day)',
    tip: 'ð, θ\'nın titreşimli hâli: dil dişlerin arasında, ses telleri çalışır.',
    words: [['they', 'day'], ['then', 'den'], ['though', 'dough'], ['breathe', 'breed'], ['there', 'dare'], ['those', 'doze']],
  },
  'w-v': {
    tr: 'w / v (west – vest)',
    tip: 'w\'de dişler dudağa değmez, dudaklar yuvarlanır ("u" gibi); v\'de üst dişler alt dudağa değer.',
    words: [['west', 'vest'], ['wine', 'vine'], ['wet', 'vet'], ['while', 'vile'], ['worse', 'verse'], ['wheel', 'veal']],
  },
  'u-uu': {
    tr: 'kısa ʊ / uzun uː (full – fool)',
    tip: 'uː uzun ve dudaklar öne; ʊ kısa ve gevşek.',
    words: [['full', 'fool'], ['pull', 'pool'], ['look', 'Luke'], ['soot', 'suit'], ['could', 'cooed']],
  },
  'er-or': {
    tr: 'ɜː / ɔː (work – walk)',
    tip: 'ɜː dudaklar düz, Türkçe "ö"ye yakın; ɔː dudaklar yuvarlak, "o" gibi uzun.',
    words: [['work', 'walk'], ['shirt', 'short'], ['firm', 'form'], ['bird', 'bored'], ['word', 'ward'], ['curse', 'course']],
  },
  voicing: {
    tr: 'sondaki sesli/sessiz (bag – back)',
    tip: 'Türkçede sondaki b/d/g sertleşir; İngilizcede bag ≠ back. Sesli ünsüzden önce ünlü biraz daha uzun okunur.',
    words: [['bag', 'back'], ['dog', 'dock'], ['prize', 'price'], ['eyes', 'ice'], ['leave', 'leaf'], ['bed', 'bet'], ['cab', 'cap'], ['card', 'cart']],
  },
  'ng-n': {
    tr: 'ŋ / n (sing – sin)',
    tip: 'ŋ dilin arkasıyla, "g" söylemeden biter; n dilin ucuyla.',
    words: [['sing', 'sin'], ['thing', 'thin'], ['rang', 'ran'], ['bang', 'ban'], ['wing', 'win']],
  },
};

// ---------------------------------------------------------------------------
// Sayılar

const TEENS: [number, number][] = [
  [13, 30],
  [14, 40],
  [15, 50],
  [16, 60],
  [17, 70],
  [18, 80],
  [19, 90],
];
const TEEN_TPL = ['It costs {n} pounds.', 'The train leaves from platform {n}.', 'She lives at number {n}.', "I'll be there in {n} minutes.", 'We need {n} chairs.', 'He turned {n} last week.', 'Gate {n}, please.'];
const TIMES: { say: string; right: string; wrong: string[] }[] = [
  { say: "It's quarter to eight.", right: '7:45', wrong: ['8:15', '8:45'] },
  { say: "It's half past six.", right: '6:30', wrong: ['5:30', '6:50'] },
  { say: "It's ten to five.", right: '4:50', wrong: ['5:10', '5:50'] },
  { say: "It's twenty past three.", right: '3:20', wrong: ['2:40', '3:40'] },
  { say: "It's quarter past eleven.", right: '11:15', wrong: ['10:45', '11:45'] },
  { say: 'The meeting starts at five to nine.', right: '8:55', wrong: ['9:05', '9:55'] },
  { say: 'The film ends at twenty-five past ten.', right: '10:25', wrong: ['9:35', '10:35'] },
  { say: 'Can we meet at half eight?', right: '8:30', wrong: ['7:30', '8:50'] },
];
const PRICES: { say: string; right: string; wrong: string[] }[] = [
  { say: "That's fifteen pounds fifty.", right: '£15.50', wrong: ['£50.15', '£50.50'] },
  { say: "That'll be thirty-four ninety-nine.", right: '$34.99', wrong: ['$43.99', '$34.19'] },
  { say: 'It was two hundred and sixty euros.', right: '€260', wrong: ['€216', '€206'] },
  { say: 'The ticket is twelve pounds eighty.', right: '£12.80', wrong: ['£12.18', '£20.80'] },
  { say: "They're nineteen ninety-five each.", right: '$19.95', wrong: ['$90.95', '$19.59'] },
  { say: 'The rent is one thousand two hundred a month.', right: '1,200', wrong: ['1,002', '2,100'] },
];
const DATES: { say: string; right: string; wrong: string[] }[] = [
  { say: 'My birthday is on the thirteenth of May.', right: '13 May', wrong: ['30 May', '3 May'] },
  { say: 'The course starts on the thirtieth of June.', right: '30 June', wrong: ['13 June', '3 June'] },
  { say: "We're leaving on the twenty-first.", right: '21st', wrong: ['23rd', '31st'] },
  { say: 'She was born in nineteen ninety.', right: '1990', wrong: ['1919', '1999'] },
  { say: 'It happened in two thousand and fifteen.', right: '2015', wrong: ['2050', '2005'] },
  { say: 'Call me on oh seven seven, double four, nine.', right: '077 449', wrong: ['077 494', '07 44 79'] },
];

// ---------------------------------------------------------------------------
// Kısaltmalar ve ekler: iki neredeyse aynı cümleden hangisi söylendi?

const FORMS: { key: string; a: string; b: string; tip: string }[] = [
  { key: 'can', a: 'I can come tomorrow.', b: "I can't come tomorrow.", tip: '"can" zayıf okunur (kən), "can\'t" vurgulu ve uzun (kɑːnt / kænt).' },
  { key: 'can', a: 'You can park here.', b: "You can't park here.", tip: '"can" zayıf okunur (kən), "can\'t" vurgulu ve uzun.' },
  { key: 'can', a: 'We can see it from here.', b: "We can't see it from here.", tip: 'Olumluda "can" neredeyse kaybolur; olumsuzda vurgu "can\'t"ın üstündedir.' },
  { key: 'd-ll', a: "I'd go by train.", b: "I'll go by train.", tip: "I'd = I would (\"ayd\"), I'll = I will (\"ayl\"). Sondaki d / l'ye dikkat." },
  { key: 'd-ll', a: "She'd call you.", b: "She'll call you.", tip: '"she\'d" d ile, "she\'ll" koyu bir l ile biter.' },
  { key: 'd-ll', a: "We'd love to.", b: "We'll love it.", tip: '"we\'d" ile "we\'ll" arasındaki fark tek bir sondaki ses.' },
  { key: 'ed', a: 'I walk to work.', b: 'I walked to work.', tip: '-ed bazen tek bir "t" sesi: walked = "wokt". Sonraki kelimeyle birleşir.' },
  { key: 'ed', a: 'They live in Leeds.', b: 'They lived in Leeds.', tip: '-ed burada "d" sesi: lived = "livd".' },
  { key: 'ed', a: 'We watch the news.', b: 'We watched the news.', tip: 'watched = "woçt"; "t" sesi "the" ile birleşir.' },
  { key: 'ed', a: 'I need some help.', b: 'I needed some help.', tip: 't/d ile biten fiillerde -ed ayrı hece: needed = "niː-dıd".' },
  { key: 's', a: 'She work there.', b: 'She works there.', tip: 'he/she/it ile fiilin sonundaki -s duyulur; dikkatli dinle.' },
  { key: 'have', a: "I've finished.", b: 'I finished.', tip: '"I\'ve" ile "I" arasındaki fark çok kısa bir "v" sesi.' },
  { key: 'have', a: "They've left.", b: 'They left.', tip: '"they\'ve" kısa bir v ile biter, sonraki kelimeye bağlanır.' },
  { key: 'have', a: 'You should have told me.', b: 'You should tell me.', tip: '"should have" hızlı konuşmada "şudıv" olur.' },
  { key: 'be', a: "They're late.", b: 'They were late.', tip: '"they\'re" tek hece ("ðeə"), "they were" iki hece.' },
  { key: 'be', a: "We're going home.", b: 'We were going home.', tip: '"we\'re" kısa; "we were" iki hece, "wə" çok zayıf.' },
  { key: 'did', a: 'Do you want some?', b: 'Did you want some?', tip: '"did you" hızlı konuşmada "dicu" olur; "do you" ise "dıyu".' },
];

// ---------------------------------------------------------------------------
// Yutulan küçük kelimeler: cümle boşluklu görünür, tamamı söylenir

const GAPS: { s: string; a: string; w: string[] }[] = [
  { s: "I'm going ___ the bank.", a: 'to', w: ['at', 'for'] },
  { s: 'Can I have a cup ___ tea?', a: 'of', w: ['a', 'for'] },
  { s: "She's ___ the kitchen.", a: 'in', w: ['on', 'at'] },
  { s: 'What ___ you think?', a: 'do', w: ['did', 'does'] },
  { s: 'Give it ___ me.', a: 'to', w: ['for', 'at'] },
  { s: "I'll see you ___ Monday.", a: 'on', w: ['in', 'at'] },
  { s: 'Some ___ them left early.', a: 'of', w: ['for', 'off'] },
  { s: "I'd rather stay ___ home.", a: 'at', w: ['in', 'to'] },
  { s: 'Where ___ you been?', a: 'have', w: ['are', 'were'] },
  { s: 'Fish ___ chips, please.', a: 'and', w: ['in', 'or'] },
  { s: 'Is it far ___ here?', a: 'from', w: ['for', 'off'] },
  { s: "I've got ___ go.", a: 'to', w: ['a', 'the'] },
  { s: 'What are you looking ___?', a: 'for', w: ['at', 'to'] },
  { s: "There's nothing ___ worry about.", a: 'to', w: ['for', 'a'] },
  { s: "Let's meet ___ six.", a: 'at', w: ['in', 'on'] },
  { s: 'Not ___ all.', a: 'at', w: ['a', 'in'] },
  { s: "I'm used ___ it.", a: 'to', w: ['at', 'with'] },
  { s: 'A lot ___ people came.', a: 'of', w: ['a', 'for'] },
  { s: 'He was ___ tired to drive.', a: 'too', w: ['so', 'very'] },
  { s: "I don't know ___ he's coming.", a: 'if', w: ['is', 'it'] },
  { s: 'Could you turn ___ off?', a: 'it', w: ['in', 'at'] },
  { s: 'We had ___ great time.', a: 'a', w: ['the', 'one'] },
  { s: 'It depends ___ the weather.', a: 'on', w: ['of', 'in'] },
  { s: "I haven't seen her ___ ages.", a: 'for', w: ['since', 'in'] },
];

// ---------------------------------------------------------------------------

const ACCENTS: Accent[] = ['en-US', 'en-GB', 'en-AU', 'en-IN'];
const rnd = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const shuffleIdx = (options: string[], right: string) => {
  const o = [...options].sort(() => Math.random() - 0.5);
  return { options: o, answer: o.indexOf(right) };
};

function pairItem(key: string, accent: Accent): MicroItem {
  const p = PAIRS[key];
  const pair = rnd(p.words);
  const word = rnd(pair);
  const { options, answer } = shuffleIdx([...pair], word);
  return { kind: 'pair', key: `pair:${key}`, say: word, options, answer, prompt: 'Hangisini duydun?', explain: p.tip, contrast: pair, accent, rate: 0.85 };
}

function numberItem(sub: 'teens' | 'time' | 'price' | 'date', accent: Accent): MicroItem {
  if (sub === 'teens') {
    const pair = rnd(TEENS);
    const n = rnd(pair);
    const say = rnd(TEEN_TPL).replace('{n}', String(n));
    const { options, answer } = shuffleIdx(pair.map(String), String(n));
    return {
      kind: 'number',
      key: 'number:teens',
      say,
      options,
      answer,
      prompt: 'Hangi sayı?',
      explain: '-teen (13–19) sonda uzun ve vurgulu: "fif-TEEN". -ty (30–90) başta vurgulu, sonu kısa: "FIF-ty".',
      contrast: [say.replace(String(n), String(pair[0])), say.replace(String(n), String(pair[1]))],
      accent,
      rate: 1,
    };
  }
  const src = sub === 'time' ? rnd(TIMES) : sub === 'price' ? rnd(PRICES) : rnd(DATES);
  const { options, answer } = shuffleIdx([src.right, ...src.wrong], src.right);
  const explain =
    sub === 'time'
      ? '"to" = -e kala, "past" = -i geçe; "half eight" İngiltere\'de 8:30 demek.'
      : sub === 'price'
        ? 'Fiyatlarda para birimi çoğu zaman söylenmez: "fifteen fifty" = 15.50.'
        : 'Tarihte sıra sayısı: "thirteenth" vurgusu sonda, "thirtieth" başta. Yıllar ikişer okunur: "nineteen ninety".';
  return { kind: 'number', key: `number:${sub}`, say: src.say, options, answer, prompt: sub === 'time' ? 'Saat kaç?' : sub === 'price' ? 'Ne kadar?' : 'Hangisi?', explain, accent, rate: 1 };
}

function formItem(accent: Accent, keyFilter?: string): MicroItem {
  const pool = keyFilter ? FORMS.filter((f) => f.key === keyFilter) : FORMS;
  const f = rnd(pool.length ? pool : FORMS);
  const say = rnd([f.a, f.b]);
  const { options, answer } = shuffleIdx([f.a, f.b], say);
  return { kind: 'form', key: `form:${f.key}`, say, options, answer, prompt: 'Hangisini duydun?', explain: f.tip, contrast: [f.a, f.b], accent, rate: 1.05 };
}

function gapItem(accent: Accent): MicroItem {
  const g = rnd(GAPS);
  const { options, answer } = shuffleIdx([g.a, ...g.w], g.a);
  return {
    kind: 'gap',
    key: 'gap',
    say: g.s.replace('___', g.a),
    options,
    answer,
    show: g.s,
    prompt: 'Boşluktaki küçük kelime?',
    explain: `"${g.a}" hızlı konuşmada zayıf okunur ve önceki kelimeye yapışır. Satırı 0.75× ile bir daha dinle.`,
    accent,
    rate: 1.1,
  };
}

// ---------------------------------------------------------------------------
// Kayıt ve set kurma

export interface MicroRecord {
  day: string;
  key: string;
  ok: boolean;
}

export async function microHistory(): Promise<MicroRecord[]> {
  return (await getMeta('microHistory')) ?? [];
}
export async function saveMicro(recs: MicroRecord[]) {
  await setMeta('microHistory', [...(await microHistory()), ...recs].slice(-1500));
}

/** Son 21 günde anahtar başına doğruluk */
export async function microStats(): Promise<Map<string, { n: number; ok: number }>> {
  const today = sessionDay();
  const m = new Map<string, { n: number; ok: number }>();
  for (const r of await microHistory()) {
    if (daysBetween(r.day, today) >= 21) continue;
    const g = m.get(r.key) ?? { n: 0, ok: 0 };
    g.n++;
    if (r.ok) g.ok++;
    m.set(r.key, g);
  }
  return m;
}

export interface MicroFocus {
  keys: string[]; // zayıf anahtarlar (mikro geçmişten)
  numbers?: boolean; // dinlemede sayı kaçırma
  linked?: boolean; // bağlı / zayıf sesler
  accent?: boolean; // aksan farkı
  pronWords?: string[]; // telaffuzda zorlanılan kelimeler
}

/** Telaffuzda zorlandığın kelimeye göre ilgili ses çifti */
export function pairForWord(w: string): string | null {
  const x = w.toLowerCase();
  if (/th/.test(x)) return /^th(e|is|at|ey|ere|ose|en|ough)/.test(x) ? 'dh-d' : 'th-t';
  if (/^w|wh/.test(x)) return 'w-v';
  if (/(ir|ur|or)k|ear|ir[^e]/.test(x)) return 'er-or';
  if (/ng$/.test(x)) return 'ng-n';
  if (/ee|ea/.test(x)) return 'i-ii';
  return null;
}

export async function buildMicroSet(n = 10, focus: MicroFocus = { keys: [] }): Promise<MicroItem[]> {
  const st = await getSettings();
  const others = ACCENTS.filter((a) => a !== st.accent);
  const acc = () => (focus.accent ? rnd(others) : Math.random() < 0.25 ? rnd(others) : st.accent);
  const pairKeys = Object.keys(PAIRS);
  const weakPairs = [...focus.keys.filter((k) => k.startsWith('pair:')).map((k) => k.slice(5)), ...(focus.pronWords ?? []).map(pairForWord).filter((k): k is string => !!k)];
  const weakForms = focus.keys.filter((k) => k.startsWith('form:')).map((k) => k.slice(5));
  const weakNums = focus.keys.filter((k) => k.startsWith('number:')).map((k) => k.slice(7) as 'teens' | 'time' | 'price' | 'date');

  // Tür dağılımı: varsayılan 3 ses, 3 sayı, 2 kısaltma, 2 boşluk; zayıf yönler payı artırır
  const w = { pair: 3 + (weakPairs.length ? 1 : 0), number: 3 + (focus.numbers || weakNums.length ? 2 : 0), form: 2 + (weakForms.length || focus.linked ? 1 : 0), gap: 2 + (focus.linked || focus.keys.includes('gap') ? 2 : 0) };
  const total = w.pair + w.number + w.form + w.gap;
  const counts = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.max(1, Math.round((v / total) * n))])) as Record<MicroKind, number>;
  const out: MicroItem[] = [];
  const usedSay = new Set<string>();
  const add = (mk: () => MicroItem) => {
    for (let t = 0; t < 8; t++) {
      const it = mk();
      if (!usedSay.has(it.say)) {
        usedSay.add(it.say);
        out.push(it);
        return;
      }
    }
  };
  for (let i = 0; i < counts.pair; i++) add(() => pairItem(weakPairs.length && i % 2 === 0 ? rnd(weakPairs) : rnd(pairKeys), acc()));
  const subs: ('teens' | 'time' | 'price' | 'date')[] = ['teens', 'time', 'price', 'date'];
  for (let i = 0; i < counts.number; i++) add(() => numberItem(weakNums.length && i % 2 === 0 ? rnd(weakNums) : i === 0 ? 'teens' : rnd(subs), acc()));
  for (let i = 0; i < counts.form; i++) add(() => formItem(acc(), weakForms.length && i === 0 ? rnd(weakForms) : undefined));
  for (let i = 0; i < counts.gap; i++) add(() => gapItem(acc()));
  return out.sort(() => Math.random() - 0.5).slice(0, n);
}

/** Zayıf yön başlığı için okunur ad */
export function microTitle(key: string): string {
  const [kind, sub] = key.split(':');
  if (kind === 'pair') return `Ses ayrımı: ${PAIRS[sub]?.tr ?? sub}`;
  if (kind === 'number') return `Sayılar: ${{ teens: '13 / 30 gibi', time: 'saatler', price: 'fiyatlar', date: 'tarih ve yıllar' }[sub] ?? sub}`;
  if (kind === 'form') return `Kısaltma: ${{ can: "can / can't", 'd-ll': "I'd / I'll", ed: '-ed eki', s: '-s eki', have: "'ve", be: "'re / were", did: 'do / did' }[sub] ?? sub}`;
  return 'Yutulan küçük kelimeler (to, of, at…)';
}

export function microTip(key: string): string {
  const [kind, sub] = key.split(':');
  if (kind === 'pair') return PAIRS[sub]?.tip ?? '';
  if (kind === 'number') return '-teen sonda vurgulu, -ty başta. Sayıyı duyduğun anda rakamla yaz.';
  if (kind === 'form') return FORMS.find((f) => f.key === sub)?.tip ?? '';
  return 'Küçük kelimeler (to, of, at, and) hızlı konuşmada "tə, əv, ət, ən" olur ve önceki kelimeye yapışır.';
}
