// Dinleme: metinler, çok sesli oynatma, ortam gürültüsü, dikte karşılaştırma ve "neden kaçırdın" analizi.
import { getMeta, getSettings, setMeta, type Settings } from './db';
import { sessionDay } from './day';
import { normalize } from './match';
import { neighbourBias } from './placement';
import { getFocus, trainsReason } from './weakness';
import { humanVoiceForLine, pickVoice, stopSpeaking, speak, type Accent } from './voice';
import { prefetchSpeech } from './tts';
import type { Cefr, Domain } from './types';

export type ListeningFormat =
  | 'dialogue'
  | 'announcement'
  | 'voicemail'
  | 'instructions'
  | 'phone-menu'
  | 'story'
  | 'discussion'
  | 'overheard'
  | 'meeting';
export type Noise = 'none' | 'cafe' | 'street' | 'station' | 'office';

export interface ListeningLine {
  s: string; // konuşmacı harfi
  accent: Accent;
  text: string;
}
export interface ListeningItem {
  id: string;
  domain: Domain;
  cefr: Cefr;
  format: ListeningFormat;
  title: string;
  task: string;
  accent: Accent;
  speed: 'slow' | 'normal' | 'fast';
  noise: Noise;
  lines: ListeningLine[];
  questions: { q: string; options: string[] }[]; // ilk seçenek doğru
  dictation: number;
  vocab: Record<string, string>; // B1 ve üstü ya da sözlükte olmayan kelimeler
}

// Dinleme kataloğu (~1,4 MB) açılışta yüklenmez: dinleme ekranları açılınca ayrı parça olarak gelir.
let catalog: Promise<ListeningItem[]> | null = null;
export function loadListening(): Promise<ListeningItem[]> {
  catalog ??= import('../../content/listening.json').then((m) => m.default as ListeningItem[]);
  return catalog;
}

export const FORMAT_TR: Record<ListeningFormat, string> = {
  dialogue: 'Konuşma',
  announcement: 'Anons',
  voicemail: 'Sesli mesaj',
  instructions: 'Talimat',
  'phone-menu': 'Telefon menüsü',
  story: 'Hikâye',
  discussion: 'Tartışma',
  overheard: 'Kulak misafiri',
  meeting: 'Toplantı',
};
export const NOISE_TR: Record<Noise, string> = { none: '', cafe: 'Kafe', street: 'Sokak', station: 'İstasyon', office: 'Ofis' };

const BASE_RATE = { slow: 0.88, normal: 1, fast: 1.08 } as const;
export const itemRate = (item: ListeningItem, userRate: number) => +(BASE_RATE[item.speed] * userRate).toFixed(2);

// ---------------------------------------------------------------------------
// Oynatma: her konuşmacıya ayrı ses (aynı aksandaysa farklı bir ses seçilir)

async function voicesFor(item: ListeningItem) {
  const map = new Map<string, SpeechSynthesisVoice | null>();
  const used: string[] = [];
  for (const l of item.lines) {
    if (map.has(l.s)) continue;
    const v = await pickVoice(l.accent, used.find((n) => n));
    const alt = v && used.includes(v.name) ? await pickVoice(l.accent, v.name) : v;
    map.set(l.s, alt);
    if (alt) used.push(alt.name);
  }
  return map;
}

export interface PlayHandle {
  stop: () => void;
  done: Promise<void>;
}

/** Satırları sırayla seslendirir. onLine: o an okunan satır (-1: bitti). */
export function playLines(item: ListeningItem, rate: number, opts: { from?: number; to?: number; onLine?: (i: number) => void } = {}): PlayHandle {
  let stopped = false;
  const done = (async () => {
    const voices = await voicesFor(item);
    const from = opts.from ?? 0;
    const to = opts.to ?? item.lines.length - 1;
    // Konuşmacı sırası: insan sesinde her konuşmacıya ayrı ses. Satırlar önceden indirilir.
    const order = [...new Set(item.lines.map((l) => l.s))];
    const speaker = (s: string) => (order.length > 1 ? order.indexOf(s) : undefined);
    void Promise.all(
      item.lines.slice(from, to + 1).map(async (l) => ({ text: l.text, voice: await humanVoiceForLine(l.accent, speaker(l.s) ?? 0), opts: { lite: order.length === 1 } })),
    ).then(prefetchSpeech);
    for (let i = from; i <= to && !stopped; i++) {
      const l = item.lines[i];
      opts.onLine?.(i);
      await speak(l.text, { accent: l.accent, rate, voice: voices.get(l.s), speaker: speaker(l.s) });
      if (!stopped && i < to) await new Promise((r) => setTimeout(r, item.lines[i + 1]?.s === l.s ? 250 : 450));
    }
    opts.onLine?.(-1);
  })();
  return {
    stop: () => {
      stopped = true;
      stopSpeaking();
    },
    done,
  };
}

// ---------------------------------------------------------------------------
// Ortam gürültüsü (Web Audio ile üretilen kahverengi gürültü, ortama göre süzülür)

let noiseCtx: AudioContext | null = null;
let noiseSrc: AudioBufferSourceNode | null = null;

const NOISE_SHAPE: Record<Exclude<Noise, 'none'>, { freq: number; gain: number }> = {
  cafe: { freq: 1100, gain: 0.11 },
  street: { freq: 600, gain: 0.14 },
  station: { freq: 450, gain: 0.16 },
  office: { freq: 1600, gain: 0.06 },
};

export function startNoise(kind: Noise) {
  stopNoise();
  if (kind === 'none') return;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new Ctx();
    const len = c.sampleRate * 4;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = NOISE_SHAPE[kind].freq;
    const g = c.createGain();
    g.gain.value = NOISE_SHAPE[kind].gain;
    src.connect(f).connect(g).connect(c.destination);
    src.start();
    noiseCtx = c;
    noiseSrc = src;
  } catch {
    /* gürültü olmadan devam */
  }
}

export function stopNoise() {
  try {
    noiseSrc?.stop();
  } catch {
    /* yok say */
  }
  void noiseCtx?.close().catch(() => undefined);
  noiseCtx = null;
  noiseSrc = null;
}

// ---------------------------------------------------------------------------
// Dikte: yazdığını metinle karşılaştır (küçük yazım hataları sayılmaz)

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export interface DictWord {
  word: string; // metindeki hali
  ok: boolean;
  typo?: boolean; // doğru duydun, yazımı biraz farklı
}

export function dictationDiff(typed: string, model: string): DictWord[] {
  const pool = normalize(typed);
  const take = (t: string): 'ok' | 'typo' | null => {
    const i = pool.indexOf(t);
    if (i !== -1) {
      pool.splice(i, 1);
      return 'ok';
    }
    if (t.length >= 4) {
      const j = pool.findIndex((x) => Math.abs(x.length - t.length) <= 2 && lev(x, t) <= (t.length >= 8 ? 2 : 1));
      if (j !== -1) {
        pool.splice(j, 1);
        return 'typo';
      }
    }
    return null;
  };
  return model
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const toks = normalize(word);
      if (!toks.length) return { word, ok: true };
      const r = toks.map(take);
      return { word, ok: r.every(Boolean), typo: r.includes('typo') && r.every(Boolean) };
    });
}

// ---------------------------------------------------------------------------
// Neden kaçırdın?

export type MissReason = 'number' | 'vocab' | 'linked' | 'accent' | 'speed' | 'other';

export const REASON_TR: Record<MissReason, { title: string; tip: string }> = {
  number: { title: 'Sayı ve isimler', tip: 'Sayıları duyduğun anda yaz; "fifteen / fifty" gibi çiftlerde vurguya dikkat et.' },
  vocab: { title: 'Bilmediğin kelime', tip: 'Bu kelimeleri Türkçesiyle birlikte bir kez daha dinle; tanıdık gelince kulak yakalar.' },
  linked: { title: 'Bağlı / zayıf okunan sesler', tip: 'Kısa kelimeler (to, of, and, can…) hızlı konuşmada yutulur: "wanna", "gonna", "kinda". Satırı 0.75× ile tekrar dinle.' },
  accent: { title: 'Aksan farkı', tip: 'Bu aksanı daha sık dinle; aynı satırı bir de alıştığın aksanla karşılaştır.' },
  speed: { title: 'Hız', tip: 'Önce 0.75×, sonra 1× dinle; hızı adım adım artır.' },
  other: { title: 'Diğer', tip: 'Satırı tekrar dinleyip metinle birlikte takip et.' },
};

const WEAK = new Set(
  'a an the to of and or at in on for from with by can could would should will shall have has had been be was were is are am do does did you your he him his her them they their it its that this there then than just us me my i we our not but if so as some any what was he she'.split(
    ' ',
  ),
);
const LEVELS: Cefr[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export function reasonFor(word: string, item: ListeningItem, lineAccent: Accent, ctx: { level: Cefr; rate: number; userAccent: Accent }): MissReason {
  const raw = word.replace(/[^A-Za-z0-9'£$€%.-]/g, '');
  const k = raw.toLowerCase().replace(/[^a-z'-]/g, '').replace(/'s$/, '');
  if (/\d/.test(raw) || /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|quarter)$/.test(k))
    return 'number';
  if (k !== 'i' && /^[A-Z]/.test(word) && !item.lines.some((l) => l.text.startsWith(word))) return 'number'; // özel isim
  const v = item.vocab[k];
  if (v && (v === '?' || LEVELS.indexOf(v as Cefr) > LEVELS.indexOf(ctx.level))) return 'vocab';
  if (WEAK.has(k) || k.includes("'")) return 'linked';
  if (lineAccent !== ctx.userAccent) return 'accent';
  if (ctx.rate >= 1.05) return 'speed';
  return 'other';
}

// ---------------------------------------------------------------------------
// Geçmiş ve seçim

export interface ListenRecord {
  id: string;
  day: string;
  at: string;
  cefr: Cefr;
  domain: Domain;
  rate: number;
  listens: number; // soruları cevaplamadan önce kaç kez dinledi
  qFirst: number; // ilk denemede doğru
  qTotal: number;
  dictWords: number;
  dictMissed: number;
  reasons: Partial<Record<MissReason, number>>;
  missed: string[];
  src?: 'clip'; // dizi/film kesiti (alan istatistiğine girmez)
}

export async function listenHistory(): Promise<ListenRecord[]> {
  return (await getMeta('listenHistory')) ?? [];
}

export async function saveListen(r: ListenRecord) {
  const h = await listenHistory();
  await setMeta('listenHistory', [...h, r].slice(-400));
}

export function listenLevel(st: Settings): Cefr {
  return (st.listenLevel ?? st.level) as Cefr;
}

/** Seviyene uygun, son 14 günde dinlemediğin metinler; alanlar karışık. */
export async function pickListening(n: number, level?: Cefr, exclude: string[] = []): Promise<ListeningItem[]> {
  const st = await getSettings();
  const lvl = level ?? listenLevel(st);
  const li = LEVELS.indexOf(lvl);
  const bias = neighbourBias(level ? 2 : (st.listenStep ?? st.speakStep));
  const h = await listenHistory();
  const focus = await getFocus();
  const today = sessionDay();
  const recent = new Set(h.filter((r) => daysBetween(r.day, today) < 14).map((r) => r.id));
  const seen = new Set(h.map((r) => r.id));
  const score = (x: ListeningItem) => {
    const d = LEVELS.indexOf(x.cefr) - li;
    // Aynı seviye en iyi; bir üstü ara sıra (zorlama), bir altı ısınma
    // Basamak 3'te üst seviye daha sık, basamak 1'de alt seviye daha sık
    const lvlScore = d === 0 ? 0 : d === 1 ? bias.up : d === -1 ? bias.down : 10 + Math.abs(d) * 5;
    const weak = (focus.listenDomain === x.domain ? -2.5 : 0) + (focus.listenReason && trainsReason(x, focus.listenReason, st.accent) ? -2 : 0);
    return lvlScore + weak + (recent.has(x.id) ? 20 : 0) + (seen.has(x.id) ? 4 : 0) + Math.random() * 2.5;
  };
  const pool = (await loadListening()).filter((x) => !exclude.includes(x.id)).sort((a, b) => score(a) - score(b));
  const out: ListeningItem[] = [];
  for (const x of pool) {
    if (out.length >= n) break;
    if (out.some((o) => o.domain === x.domain) && pool.length > n * 3) continue;
    out.push(x);
  }
  return out;
}

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
