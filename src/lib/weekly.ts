// Haftalık rapor: pazartesi–pazar. Konuşma süresi, iki seviye ve değişimi, en büyük 3 zayıf yön + somut eylem,
// geçen haftanın odağının ne olduğu. Her hafta bir özet saklanır, böylece haftalar karşılaştırılabilir.
import { allItems, allSessions, getMeta, setMeta } from './db';
import { sessionDay } from './day';
import { listenHistory } from './listening';
import { weaknesses, type Weakness } from './weakness';

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(Date.parse(d) + n * DAY);

/** O günün haftasının pazartesisi (YYYY-MM-DD) */
export function mondayOf(day: string): string {
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = pazar
  return addDays(day, -((wd + 6) % 7));
}

export interface WeekStats {
  key: string; // pazartesi
  from: string;
  to: string; // pazar (bu haftaysa bugün)
  days: number; // pratik yapılan gün
  speakingMs: number;
  listeningMs: number;
  sessions: number;
  scenarios: number;
  scenarioOk: number;
  listenTexts: number;
  qFirst: number;
  qTotal: number;
  dictWords: number;
  dictHit: number;
  newWords: number;
  usedWords: number; // cümlede kullanılan (4. basamak ve üstü kanıt)
  speak: number | null; // hafta sonundaki basamak
  listen: number | null;
  speakStart: number | null; // hafta başındaki basamak
  listenStart: number | null;
}

export interface WeekSnapshot {
  key: string;
  top: { key: string; title: string; action: string; severity: number }[];
  speak: number | null;
  listen: number | null;
}

function levelAt(log: { day: string; speak: number; listen: number }[], day: string) {
  const before = log.filter((e) => e.day <= day);
  return before.at(-1) ?? null;
}

// ---------------------------------------------------------------------------

export async function weekStats(monday: string): Promise<WeekStats> {
  const today = sessionDay();
  const from = monday;
  const to = addDays(monday, 6) < today ? addDays(monday, 6) : today;
  const inWeek = (d: string) => d.slice(0, 10) >= from && d.slice(0, 10) <= to;

  const sessions = (await allSessions()).filter((s) => inWeek(s.day));
  const dur = (s: { startedAt: string; endedAt?: string }) => (s.endedAt ? Math.max(0, Date.parse(s.endedAt) - Date.parse(s.startedAt)) : 0);
  const scen = ((await getMeta('scenarioHistory')) ?? []).filter((h) => inWeek(h.day));
  const lis = (await listenHistory()).filter((r) => inWeek(r.day));
  const items = await allItems();
  const used = items.filter((i) => i.type === 'word' && i.attempts.some((a) => (a.kind === 'use' || a.kind === 'spontaneous') && a.correct && inWeek(a.at)));
  const log = (await getMeta('levelLog')) ?? [];
  const end = levelAt(log, to);
  const start = levelAt(log, addDays(from, -1)) ?? log.find((e) => inWeek(e.day)) ?? null;

  return {
    key: monday,
    from,
    to,
    days: new Set(sessions.map((s) => s.day)).size,
    speakingMs: sessions.reduce((n, s) => n + (s.speakingMs || 0), 0),
    listeningMs: sessions.filter((s) => s.kind === 'listening').reduce((n, s) => n + dur(s), 0),
    sessions: sessions.length,
    scenarios: scen.length,
    scenarioOk: scen.filter((h) => h.success).length,
    listenTexts: lis.length,
    qFirst: lis.reduce((n, r) => n + r.qFirst, 0),
    qTotal: lis.reduce((n, r) => n + r.qTotal, 0),
    dictWords: lis.reduce((n, r) => n + r.dictWords, 0),
    dictHit: lis.reduce((n, r) => n + r.dictWords - r.dictMissed, 0),
    newWords: items.filter((i) => i.type === 'word' && inWeek(i.introducedOn)).length,
    usedWords: used.length,
    speak: end?.speak ?? null,
    listen: end?.listen ?? null,
    speakStart: start?.speak ?? null,
    listenStart: start?.listen ?? null,
  };
}

export interface WeeklyReport {
  week: WeekStats;
  prev: WeekStats;
  top: Weakness[]; // en büyük 3 zayıf yön
  lastFocus: { title: string; status: 'better' | 'same' | 'worse' | 'gone' }[]; // geçen haftanın zayıf yönleri bu hafta
  current: boolean;
}

/** Bu hafta (offset 0) ya da geçmiş haftalar (offset -1, -2 …) */
export async function weeklyReport(offset = 0): Promise<WeeklyReport> {
  const monday = addDays(mondayOf(sessionDay()), offset * 7);
  const [week, prev] = await Promise.all([weekStats(monday), weekStats(addDays(monday, -7))]);
  const snaps = (await getMeta('weekSnapshots')) ?? [];
  const current = offset === 0;
  let top: Weakness[];
  if (current) {
    top = (await weaknesses()).slice(0, 3);
    const snap: WeekSnapshot = { key: monday, top: top.map((w) => ({ key: w.key, title: w.title, action: w.action, severity: w.severity })), speak: week.speak, listen: week.listen };
    await setMeta('weekSnapshots', [...snaps.filter((s) => s.key !== monday), snap].slice(-60));
  } else {
    const s = snaps.find((x) => x.key === monday);
    top = (s?.top ?? []).map((t) => ({ ...t, kind: 'grammar', evidence: '', examples: [], n: 0, score: t.severity }) as Weakness);
  }
  // Geçen haftanın odağı: bu hafta ne durumda?
  const before = snaps.find((x) => x.key === addDays(monday, -7));
  const nowAll = current ? await weaknesses() : top;
  const lastFocus = (before?.top ?? []).map((t) => {
    const n = nowAll.find((w) => w.key === t.key);
    const status: 'better' | 'same' | 'worse' | 'gone' = !n ? 'gone' : n.severity < t.severity - 0.1 ? 'better' : n.severity > t.severity + 0.1 ? 'worse' : 'same';
    return { title: t.title, status };
  });
  return { week, prev, top, lastFocus, current };
}

/** Ana ekran: geçen haftanın raporu henüz açılmadıysa haber ver (pazartesi ve sonrası). */
export async function weeklyUnseen(): Promise<boolean> {
  const lastMonday = addDays(mondayOf(sessionDay()), -7);
  const seen = (await getMeta('weekSeen')) ?? '';
  if (seen >= lastMonday) return false;
  const s = await weekStats(lastMonday);
  return s.sessions > 0;
}

export async function markWeekSeen(monday: string) {
  const seen = (await getMeta('weekSeen')) ?? '';
  if (monday > seen) await setMeta('weekSeen', monday);
}

export const weekLabel = (w: WeekStats) => {
  const f = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  return `${f(w.from)} – ${f(addDays(w.from, 6))}`;
};
