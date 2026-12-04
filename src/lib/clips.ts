// Dizi/film kesitleri: YouTube bağlantısı + aralık → transkript, Türkçe sorular, dikte. Kütüphane cihazda (meta.clips).
import { trackFailure, trackGemini } from './usage';
import { getMeta, getSettings, setMeta } from './db';
import { sessionDay } from './day';
import { chatJson } from './llm';
import { logDiag } from './diag';
import type { ListeningItem } from './listening';
import type { Cefr, Domain } from './types';

export interface ClipLine {
  t: number | null; // videodaki mutlak saniye (bilinmiyorsa null)
  s: string;
  text: string;
}
export interface Clip {
  id: string;
  videoId: string;
  start: number;
  end: number;
  title: string;
  task: string;
  cefr: Cefr;
  domain: Domain;
  lines: ClipLine[];
  questions: { q: string; options: string[] }[]; // ilk seçenek doğru
  dictation: number;
  vocab: Record<string, string>; // kelime → Türkçe
  source: 'ai' | 'transcript-ai' | 'transcript' | 'captions';
  addedAt: string;
  practiced: number;
  lastDay?: string;
  due?: string; // tekrar günü (YYYY-MM-DD)
  lastScore?: number; // 0..1
}

// ---------------------------------------------------------------------------
// Bağlantı ve zaman

/** youtu.be/ID, watch?v=ID, shorts/ID, embed/ID; t=1m20s / t=80 parametresi. */
export function parseYouTube(input: string): { videoId: string; t: number | null } | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return { videoId: s, t: null };
  let u: URL;
  try {
    u = new URL(s.startsWith('http') ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1, 12);
  else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    id = u.searchParams.get('v') ?? u.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{11})/)?.[1] ?? null;
  }
  if (!id || !/^[\w-]{11}$/.test(id)) return null;
  const tp = u.searchParams.get('t') ?? u.searchParams.get('start');
  return { videoId: id, t: tp ? parseTime(tp) : null };
}

/** "83", "1:23", "1.23", "1,23", "01:02:03", "1m23s", "83s" → saniye ("1.23" = 1 dk 23 sn: iPhone sayı klavyesinde ":" yok) */
export function parseTime(v: string): number | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  const dot = s.match(/^(?:(\d+)[.,])?(\d+)[.,](\d{1,2})$/);
  if (dot) return +(dot[1] ?? 0) * 3600 + +dot[2] * 60 + +dot[3];
  if (/^\d+(\.\d+)?s?$/.test(s)) return Math.floor(parseFloat(s));
  const hms = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (hms && (hms[1] || hms[2] || hms[3])) return +(hms[1] ?? 0) * 3600 + +(hms[2] ?? 0) * 60 + +(hms[3] ?? 0);
  if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((a, p) => a * 60 + +p, 0);
  return null;
}

export const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

export const MAX_RANGE = 30 * 60; // bir kesitte en çok 30 dk
export const CHUNK = 600; // yapay zekâya tek seferde en çok 10 dk

// ---------------------------------------------------------------------------
// Transkript (YouTube "Transkripti göster" kopyası ya da düz metin)

const TS = /^\[?(\d{1,2}(?::\d{1,2}){1,2})\]?$/;

export function parseTranscript(raw: string, start: number, end: number): ClipLine[] {
  const rows = raw
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const out: ClipLine[] = [];
  let pending: number | null = null;
  for (const row of rows) {
    const only = row.match(TS);
    if (only) {
      pending = parseTime(only[1]);
      continue;
    }
    const lead = row.match(/^\[?(\d{1,2}(?::\d{1,2}){1,2})\]?\s+(.+)$/);
    let t = pending;
    let text = row;
    if (lead) {
      t = parseTime(lead[1]);
      text = lead[2];
    }
    pending = null;
    // Konuşmacı etiketi: "A: …", "JOEY: …", "- …"
    let s = '';
    const sp = text.match(/^([A-Z][A-Za-z]{0,14}):\s+(.+)$/);
    if (sp) {
      s = sp[1];
      text = sp[2];
    }
    text = text.replace(/^[-–—]\s*/, '').replace(/\[[^\]]*\]|\([^)]*\)|♪/g, '').replace(/\s+/g, ' ').trim();
    if (!/[A-Za-z]/.test(text)) continue;
    out.push({ t, s, text });
  }
  // Zaman damgası varsa aralık dışını at (tamamı dışarıdaysa kullanıcı aralığı yanlış girmiştir: hepsini koru).
  const timed = out.filter((l) => l.t !== null);
  const inside = out.filter((l) => l.t === null || (l.t >= start - 1 && l.t <= end));
  const lines = timed.length && inside.length >= 2 ? inside : out;
  // Konuşmacıları A, B, C… yap
  const names = [...new Set(lines.map((l) => l.s).filter(Boolean))];
  return lines.map((l) => ({ ...l, s: l.s ? String.fromCharCode(65 + Math.min(names.indexOf(l.s), 5)) : 'A' }));
}

const words = (t: string) => t.split(/\s+/).filter(Boolean);

export function pickDictation(lines: ClipLine[]): number {
  let best = 0;
  let score = -1;
  lines.forEach((l, i) => {
    const n = words(l.text).length;
    const sc = n >= 6 && n <= 14 ? 100 - Math.abs(10 - n) : n >= 4 && n <= 18 ? 50 - Math.abs(10 - n) : 0;
    if (sc > score) (best = i), (score = sc);
  });
  return best;
}

// ---------------------------------------------------------------------------
// Çevrimdışı soru üretimi: "Bu satırda hangi kelimeyi duydun?"

const STOP = new Set(
  'the a an and or but to of in on at for with is are was were be been am i you he she it we they me him her us them my your his our their this that these those do does did not no yes so if then just oh okay ok yeah well what who how why when where there here have has had will would can could should'.split(
    ' ',
  ),
);

const clean = (w: string) => w.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');

export function offlineQuestions(lines: ClipLine[], dictation: number, seed = 1): { q: string; options: string[] }[] {
  const seen = new Set<string>();
  const all = lines
    .flatMap((l) => words(l.text).map(clean))
    .filter((w) => w.length >= 3 && !STOP.has(w.toLowerCase()) && !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase()));
  let r = seed;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const candidates = lines
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => i !== dictation && words(l.text).length >= 4)
    .sort(() => rnd() - 0.5);
  const qs: { q: string; options: string[] }[] = [];
  for (const { l } of candidates) {
    const ws = words(l.text);
    const keys = ws.map(clean).filter((w) => w.length >= 3 && !STOP.has(w.toLowerCase()));
    if (!keys.length) continue;
    const key = keys.sort((a, b) => b.length - a.length)[0];
    const near = all
      .filter((w) => w.toLowerCase() !== key.toLowerCase() && !ws.some((x) => clean(x).toLowerCase() === w.toLowerCase()))
      .sort((a, b) => Math.abs(a.length - key.length) - Math.abs(b.length - key.length) || (a[0] === key[0] ? -1 : 1));
    if (near.length < 2) continue;
    const gap = ws.map((w) => (clean(w) === key ? w.replace(key, '___') : w)).join(' ');
    qs.push({ q: `Hangi kelimeyi duydun? “${gap}”`, options: [key, near[0], near[1]] });
    if (qs.length >= 3) break;
  }
  return qs;
}

// ---------------------------------------------------------------------------
// Hazırlama

export type Prepared = Pick<Clip, 'title' | 'task' | 'cefr' | 'lines' | 'questions' | 'dictation' | 'vocab' | 'source'>;

interface AiClip {
  ok?: boolean;
  reason?: string;
  title?: string;
  task?: string;
  cefr?: string;
  lines?: { t?: number; s?: string; text?: string }[];
  questions?: { q?: string; options?: string[] }[];
  dictation?: number;
  vocab?: Record<string, string>;
}

const CEFRS: Cefr[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

function normalizeAi(j: AiClip, source: Prepared['source'], fallbackLines?: ClipLine[]): Prepared | null {
  const lines: ClipLine[] =
    (j.lines ?? [])
      .filter((l) => l.text && /[A-Za-z]/.test(l.text))
      .map((l) => ({ t: typeof l.t === 'number' && isFinite(l.t) ? l.t : null, s: (l.s ?? 'A').slice(0, 1).toUpperCase() || 'A', text: l.text!.trim() })) ?? [];
  const useLines = lines.length >= 2 ? lines : (fallbackLines ?? []);
  if (useLines.length < 2) return null;
  const questions = (j.questions ?? []).filter((q) => q.q && (q.options?.length ?? 0) >= 2).map((q) => ({ q: q.q!, options: q.options!.slice(0, 4) }));
  const d = typeof j.dictation === 'number' && useLines[j.dictation] && words(useLines[j.dictation].text).length <= 18 ? j.dictation : pickDictation(useLines);
  return {
    title: (j.title ?? '').slice(0, 60) || 'Sahne',
    task: j.task ?? 'Kim ne istiyor, nasıl hissediyor?',
    cefr: CEFRS.includes(j.cefr as Cefr) ? (j.cefr as Cefr) : 'B2',
    lines: useLines,
    questions: questions.length ? questions : offlineQuestions(useLines, d),
    dictation: d,
    vocab: j.vocab ?? {},
    source,
  };
}

interface ClipResponse extends AiClip {
  details?: string[];
  provider?: string;
  fallback?: string;
  captions?: { t: number; text: string }[];
  duration?: number;
}

export interface PrepareError {
  error: string;
  details?: string; // teşhis için (ekranda küçük yazıyla)
}

/**
 * Worker'daki Gemini videoyu izler. Uzun aralık 10 dakikalık parçalara bölünür ve sırayla hazırlanır.
 * Gemini izleyemezse Worker YouTube'un İngilizce altyazısını döndürür; sorular o metinden üretilir.
 */
export async function prepareFromVideo(videoId: string, start: number, end: number, onProgress?: (done: number, total: number) => void): Promise<Prepared | PrepareError> {
  const s = await getSettings();
  if (!s.workerUrl || !s.secret) return { error: 'Otomatik hazırlama için Ayarlar’da Worker gerekli.' };
  const chunks: [number, number][] = [];
  for (let a = start; a < end - 1; a += CHUNK) chunks.push([a, Math.min(end, a + CHUNK)]);
  const parts: Prepared[] = [];
  const captionLines: ClipLine[] = [];
  const reasons: string[] = [];
  const details: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    onProgress?.(i, chunks.length);
    const [a, b] = chunks[i];
    try {
      const res = await fetch(s.workerUrl.replace(/\/$/, '') + '/api/clip', {
        method: 'POST',
        headers: { authorization: `Bearer ${s.secret}`, 'content-type': 'application/json' },
        body: JSON.stringify({ videoId, start: a, end: b }),
      });
      const j = (await res.json().catch(() => ({}))) as ClipResponse;
      if (res.ok && j.ok !== false) {
        trackGemini(j.provider, j.fallback);
        const p = normalizeAi(j, 'ai');
        if (p) parts.push(p);
        else reasons.push('Kesitte yeterli İngilizce konuşma bulunamadı.');
        continue;
      }
      reasons.push(j.reason ?? `Sunucu hatası (${res.status}).`);
      details.push(...(j.details ?? []));
      trackFailure(j.details);
      for (const c of j.captions ?? []) captionLines.push({ t: c.t, s: 'A', text: c.text });
    } catch {
      reasons.push('Sunucuya ulaşılamadı.');
    }
  }
  onProgress?.(chunks.length, chunks.length);
  if (!parts.length && captionLines.length >= 2) {
    const p = await prepareFromLines(captionLines);
    return { ...p, source: p.source === 'transcript-ai' ? 'captions' : p.source };
  }
  if (!parts.length) {
    const error = [...new Set(reasons)].join(' ') || 'Video izlenemedi.';
    logDiag('kesit', `${videoId}: ${error}`, details.join(' | '));
    return { error, details: details.join(' | ').slice(0, 600) || undefined };
  }
  if (parts.length === 1 && !captionLines.length) return parts[0];
  return mergeParts(parts, captionLines);
}

/** Parçaları tek kesitte birleştirir: satırlar zamana göre, her parçadan en çok 2 soru (toplam 6), sözcükler 12. */
export function mergeParts(parts: Prepared[], extraLines: ClipLine[] = []): Prepared {
  const lines = [...parts.flatMap((p) => p.lines), ...extraLines].sort((x, y) => (x.t ?? 0) - (y.t ?? 0));
  const rank = (c: Cefr) => CEFRS.indexOf(c);
  return {
    title: parts[0].title,
    task: parts[0].task,
    cefr: parts.map((p) => p.cefr).sort((x, y) => rank(y) - rank(x))[0],
    lines,
    questions: parts.flatMap((p) => p.questions.slice(0, 2)).slice(0, 6),
    dictation: pickDictation(lines),
    vocab: Object.fromEntries(parts.flatMap((p) => Object.entries(p.vocab)).slice(0, 12)),
    source: 'ai',
  };
}

/** Yapıştırılan transkriptten: Worker varsa Türkçe sorular yapay zekâdan, yoksa cihazda boşluk doldurma. */
export async function prepareFromTranscript(raw: string, start: number, end: number): Promise<Prepared | PrepareError> {
  const lines = parseTranscript(raw, start, end);
  if (lines.length < 2) return { error: 'En az iki İngilizce satır gerekli.' };
  return prepareFromLines(lines);
}

/** Hazır satırlardan (yapıştırılan transkript ya da YouTube altyazısı): sorular yapay zekâdan, olmazsa cihazda. */
async function prepareFromLines(lines: ClipLine[]): Promise<Prepared> {
  const d = pickDictation(lines);
  const s = await getSettings();
  if (s.workerUrl && s.secret) {
    try {
      const j = await chatJson<AiClip>(
        [
          {
            role: 'user',
            content: `A Turkish learner will watch this film/TV clip without subtitles. Transcript:
${lines.map((l, i) => `${i}. ${l.s}: ${l.text}`).join('\n')}

Return ONLY JSON: {"title": "short Turkish scene title (max 5 words)", "cefr": "A2|B1|B2|C1", "task": "one short Turkish sentence: what to listen for",
"questions": [{"q": "Turkish question", "options": ["correct (Turkish)", "wrong", "wrong"]}], "dictation": <index of a clear 6-14 word line>,
"vocab": {"word or phrase from the clip": "Turkish meaning"}}
2-3 questions: one gist/attitude, one detail. Correct option ALWAYS first. Wrong options plausible. vocab: max 8, B1+ words, idioms, slang.`,
          },
        ],
        'content',
        900,
      );
      const p = normalizeAi({ ...j, lines: undefined }, 'transcript-ai', lines);
      if (p) return p;
    } catch {
      /* çevrimdışı yola düş */
    }
  }
  return { title: 'Sahne', task: 'Satırları yakalamaya çalış.', cefr: 'B2', lines, questions: offlineQuestions(lines, d), dictation: d, vocab: {}, source: 'transcript' };
}

// ---------------------------------------------------------------------------
// Kütüphane ve tekrar

export async function listClips(): Promise<Clip[]> {
  return (await getMeta('clips')) ?? [];
}

export async function saveClip(c: Clip) {
  const all = await listClips();
  const i = all.findIndex((x) => x.id === c.id);
  if (i >= 0) all[i] = c;
  else all.push(c);
  await setMeta('clips', all);
}

export async function deleteClip(id: string) {
  await setMeta(
    'clips',
    (await listClips()).filter((c) => c.id !== id),
  );
}

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Alıştırma bitti: dikte ≥ %90 ve sorular tam → 14 gün, değilse 3 gün sonra tekrar. */
export function afterPractice(c: Clip, score: number): Clip {
  const day = sessionDay();
  const good = score >= 0.9;
  return { ...c, practiced: c.practiced + 1, lastDay: day, lastScore: score, due: addDays(day, good ? 14 : 3) };
}

export const isDue = (c: Clip, day = sessionDay()) => !c.practiced || (c.due ? c.due <= day : false);

/** Sıra: tekrar zamanı gelenler (en eskisi önce), sonra hiç çalışılmayanlar, sonra kalanlar. */
export function sortClips(cs: Clip[], day = sessionDay()) {
  const rank = (c: Clip) => (c.practiced && isDue(c, day) ? 0 : !c.practiced ? 1 : 2);
  return [...cs].sort((a, b) => rank(a) - rank(b) || (a.due ?? '').localeCompare(b.due ?? '') || b.addedAt.localeCompare(a.addedAt));
}

/** Dinleme modülünün "neden kaçırdın" analizine uygun sahte metin nesnesi. */
export function clipAsItem(c: Clip, accent: ListeningItem['accent']): ListeningItem {
  return {
    id: `CLIP-${c.id}`,
    domain: c.domain,
    cefr: c.cefr,
    format: 'dialogue',
    title: c.title,
    task: c.task,
    accent,
    speed: 'fast',
    noise: 'none',
    lines: c.lines.map((l) => ({ s: l.s, accent, text: l.text })),
    questions: c.questions,
    dictation: c.dictation,
    vocab: Object.fromEntries(Object.keys(c.vocab).map((w) => [w.toLowerCase(), '?'])),
  };
}

/** Bir satırın oynatma aralığı (zaman damgası yoksa tüm kesit). */
export function lineRange(c: Clip, i: number): [number, number] {
  const t = c.lines[i]?.t;
  if (t === null || t === undefined) return [c.start, c.end];
  const next = c.lines.slice(i + 1).find((l) => l.t !== null && l.t! > t)?.t ?? Math.min(c.end, t + 6);
  return [Math.max(c.start, t - 0.4), Math.min(c.end, next + 0.3)];
}

// ---------------------------------------------------------------------------
// Sahne kataloğu: doğrulanamayan video kimliği yerine YouTube araması

export interface Scene {
  id: string;
  tr: string;
  query: string;
  cefr: Cefr;
  domain: Domain;
}

export const SCENES: Scene[] = [
  { id: 'cafe-order', tr: 'Kafede sipariş', query: 'ordering coffee scene movie', cefr: 'A2', domain: 'food' },
  { id: 'restaurant-complain', tr: 'Restoranda şikâyet', query: 'restaurant complaint scene tv show', cefr: 'B1', domain: 'food' },
  { id: 'first-date', tr: 'İlk buluşma', query: 'awkward first date scene', cefr: 'B1', domain: 'social' },
  { id: 'meet-parents', tr: 'Aileyle tanışma', query: 'meeting the parents dinner scene', cefr: 'B2', domain: 'social' },
  { id: 'party-smalltalk', tr: 'Partide sohbet', query: 'party small talk scene sitcom', cefr: 'B1', domain: 'social' },
  { id: 'breakup', tr: 'Ayrılık konuşması', query: 'breakup conversation scene', cefr: 'B2', domain: 'conflict' },
  { id: 'apology', tr: 'Kavga sonrası özür', query: 'apology scene after argument', cefr: 'B2', domain: 'conflict' },
  { id: 'roommate-fight', tr: 'Ev arkadaşı kavgası', query: 'roommate argument scene sitcom', cefr: 'B2', domain: 'conflict' },
  { id: 'neighbour', tr: 'Komşuyla gerginlik', query: 'annoying neighbour scene', cefr: 'B1', domain: 'conflict' },
  { id: 'job-interview', tr: 'İş görüşmesi', query: 'job interview scene movie', cefr: 'B1', domain: 'work' },
  { id: 'fired', tr: 'İşten çıkarılma', query: 'getting fired scene', cefr: 'B2', domain: 'work' },
  { id: 'office-meeting', tr: 'Ofis toplantısı', query: 'office meeting scene sitcom', cefr: 'B2', domain: 'work' },
  { id: 'pitch', tr: 'Fikir sunumu', query: 'business pitch scene movie', cefr: 'C1', domain: 'work' },
  { id: 'negotiation', tr: 'Pazarlık', query: 'negotiation scene movie', cefr: 'C1', domain: 'work' },
  { id: 'shop-return', tr: 'Mağazada iade', query: 'returning item store scene', cefr: 'A2', domain: 'shopping' },
  { id: 'salesman', tr: 'Israrcı satıcı', query: 'pushy salesman scene', cefr: 'B1', domain: 'shopping' },
  { id: 'airport', tr: 'Havalimanında', query: 'airport check in scene movie', cefr: 'B1', domain: 'travel' },
  { id: 'hotel-checkin', tr: 'Otele giriş', query: 'hotel check in scene', cefr: 'A2', domain: 'travel' },
  { id: 'lost-directions', tr: 'Yol sormak', query: 'asking for directions scene', cefr: 'A2', domain: 'transport' },
  { id: 'taxi', tr: 'Takside', query: 'taxi conversation scene', cefr: 'B1', domain: 'transport' },
  { id: 'road-trip', tr: 'Araba yolculuğu', query: 'road trip car conversation scene', cefr: 'B2', domain: 'transport' },
  { id: 'doctor', tr: 'Doktorda', query: 'doctor appointment scene', cefr: 'B1', domain: 'health' },
  { id: 'hospital-news', tr: 'Hastanede haber', query: 'hospital bad news scene', cefr: 'C1', domain: 'health' },
  { id: 'flat-viewing', tr: 'Ev bakmak', query: 'apartment viewing scene', cefr: 'B1', domain: 'home' },
  { id: 'landlord', tr: 'Ev sahibiyle', query: 'landlord argument scene', cefr: 'B2', domain: 'home' },
  { id: 'bank', tr: 'Bankada', query: 'bank scene movie conversation', cefr: 'B1', domain: 'services' },
  { id: 'police', tr: 'Polise ifade', query: 'police interview scene', cefr: 'C1', domain: 'services' },
  { id: 'phone-call', tr: 'Telefon konuşması', query: 'phone call scene movie', cefr: 'B1', domain: 'phone' },
  { id: 'voicemail', tr: 'Sesli mesaj', query: 'voicemail scene tv show', cefr: 'B1', domain: 'phone' },
  { id: 'debate', tr: 'Yemekte tartışma', query: 'dinner table debate scene', cefr: 'C1', domain: 'opinion' },
  { id: 'speech', tr: 'Etkileyici konuşma', query: 'inspiring speech scene movie', cefr: 'C1', domain: 'opinion' },
  // Genişletme (04.12.2026): her alanda 6 sahne türü
  { id: 'bakery', tr: 'Fırında', query: 'bakery scene ordering bread tv show', cefr: 'A2', domain: 'food' },
  { id: 'dinner-party', tr: 'Akşam yemeği daveti', query: 'dinner party scene conversation', cefr: 'B2', domain: 'food' },
  { id: 'cooking-together', tr: 'Birlikte yemek yapmak', query: 'cooking together kitchen scene', cefr: 'B1', domain: 'food' },
  { id: 'wrong-order', tr: 'Yanlış sipariş', query: 'wrong order restaurant scene', cefr: 'B1', domain: 'food' },
  { id: 'market-stall', tr: 'Pazarda', query: 'street market haggling scene', cefr: 'B1', domain: 'shopping' },
  { id: 'clothes-shopping', tr: 'Kıyafet alışverişi', query: 'clothes shopping fitting room scene', cefr: 'A2', domain: 'shopping' },
  { id: 'car-buying', tr: 'Araba almak', query: 'car dealership scene', cefr: 'B2', domain: 'shopping' },
  { id: 'supermarket', tr: 'Süpermarket kasası', query: 'supermarket checkout scene sitcom', cefr: 'A2', domain: 'shopping' },
  { id: 'train-station', tr: 'Tren istasyonunda', query: 'train station ticket scene', cefr: 'A2', domain: 'transport' },
  { id: 'bus-stranger', tr: 'Otobüste yabancıyla', query: 'conversation with stranger on bus scene', cefr: 'B1', domain: 'transport' },
  { id: 'driving-lesson', tr: 'Direksiyon dersi', query: 'driving lesson scene', cefr: 'B1', domain: 'transport' },
  { id: 'travel-delay', tr: 'Rötar ve iptal', query: 'flight cancelled airport desk scene', cefr: 'B2', domain: 'travel' },
  { id: 'tour-guide', tr: 'Rehberli tur', query: 'tour guide scene movie', cefr: 'B1', domain: 'travel' },
  { id: 'lost-luggage', tr: 'Kayıp bavul', query: 'lost luggage airport scene', cefr: 'B1', domain: 'travel' },
  { id: 'passport-control', tr: 'Pasaport kontrolü', query: 'passport control border scene', cefr: 'B2', domain: 'travel' },
  { id: 'pharmacy', tr: 'Eczanede', query: 'pharmacy scene tv show', cefr: 'A2', domain: 'health' },
  { id: 'dentist', tr: 'Dişçide', query: 'dentist scene funny', cefr: 'B1', domain: 'health' },
  { id: 'therapy', tr: 'Terapi seansı', query: 'therapy session scene', cefr: 'C1', domain: 'health' },
  { id: 'emergency-room', tr: 'Acil serviste', query: 'emergency room scene tv', cefr: 'B2', domain: 'health' },
  { id: 'moving-in', tr: 'Eve taşınma', query: 'moving in together scene', cefr: 'B1', domain: 'home' },
  { id: 'house-rules', tr: 'Ev kuralları', query: 'flatmate house rules scene sitcom', cefr: 'B1', domain: 'home' },
  { id: 'repairman', tr: 'Tamirci geliyor', query: 'plumber repairman scene', cefr: 'B1', domain: 'home' },
  { id: 'family-breakfast', tr: 'Aile kahvaltısı', query: 'family breakfast kitchen scene', cefr: 'A2', domain: 'home' },
  { id: 'post-office', tr: 'Postanede', query: 'post office scene sitcom', cefr: 'A2', domain: 'services' },
  { id: 'hairdresser', tr: 'Kuaförde', query: 'hairdresser salon scene', cefr: 'B1', domain: 'services' },
  { id: 'customer-service', tr: 'Müşteri hizmetleri', query: 'customer service call scene', cefr: 'B2', domain: 'services' },
  { id: 'lawyer', tr: 'Avukatla görüşme', query: 'lawyer client meeting scene', cefr: 'C1', domain: 'services' },
  { id: 'first-day-work', tr: 'İşte ilk gün', query: 'first day at new job scene', cefr: 'B1', domain: 'work' },
  { id: 'meet-strangers', tr: 'Yeni insanlarla tanışma', query: 'meeting new people introduction scene', cefr: 'A2', domain: 'social' },
  { id: 'old-friend', tr: 'Eski dostla karşılaşma', query: 'running into old friend scene', cefr: 'B1', domain: 'social' },
  { id: 'wedding-toast', tr: 'Düğün konuşması', query: 'wedding toast speech scene', cefr: 'C1', domain: 'social' },
  { id: 'video-call', tr: 'Görüntülü arama', query: 'video call scene funny', cefr: 'B1', domain: 'phone' },
  { id: 'wrong-number', tr: 'Yanlış numara', query: 'wrong number phone call scene', cefr: 'A2', domain: 'phone' },
  { id: 'phone-argument', tr: 'Telefonda tartışma', query: 'argument on the phone scene', cefr: 'B2', domain: 'phone' },
  { id: 'emergency-call', tr: 'Acil arama', query: '911 call scene movie', cefr: 'B2', domain: 'phone' },
  { id: 'family-argument', tr: 'Aile tartışması', query: 'family argument dinner scene', cefr: 'C1', domain: 'conflict' },
  { id: 'make-up', tr: 'Barışma', query: 'making up after fight scene', cefr: 'B1', domain: 'conflict' },
  { id: 'interview-tv', tr: 'Televizyon röportajı', query: 'tv interview scene movie', cefr: 'C1', domain: 'opinion' },
  { id: 'persuade-friend', tr: 'Arkadaşı ikna etmek', query: 'convincing a friend scene', cefr: 'B1', domain: 'opinion' },
  { id: 'film-review', tr: 'Film hakkında konuşmak', query: 'friends discussing a movie scene', cefr: 'B1', domain: 'opinion' },
  { id: 'courtroom', tr: 'Mahkeme konuşması', query: 'courtroom closing argument scene', cefr: 'C1', domain: 'opinion' },
];

export const searchUrl = (s: Scene) => `https://www.youtube.com/results?search_query=${encodeURIComponent(s.query)}`;

/** Seviye ve zayıf alana göre sıralı sahne önerileri. Eşit uygunlukta alanlar sırayla karışır;
 *  `page` ile sonraki öneriler (katalog bitince başa döner). */
export function suggestScenes(level: Cefr, weakDomain?: Domain, n = 6, page = 0): Scene[] {
  const li = CEFRS.indexOf(level);
  const rank = new Map<string, number>();
  const seen: Record<string, number> = {};
  for (const s of SCENES) rank.set(s.id, (seen[s.domain] = (seen[s.domain] ?? -1) + 1));
  const sorted = [...SCENES]
    .map((s) => ({ s, d: Math.abs(CEFRS.indexOf(s.cefr) - li) - (s.domain === weakDomain ? 2 : 0) + (CEFRS.indexOf(s.cefr) < li - 1 ? 1 : 0) }))
    .sort((a, b) => a.d - b.d || rank.get(a.s.id)! - rank.get(b.s.id)!)
    .map((x) => x.s);
  const start = (page * n) % sorted.length;
  return [...sorted, ...sorted].slice(start, start + Math.min(n, sorted.length));
}
