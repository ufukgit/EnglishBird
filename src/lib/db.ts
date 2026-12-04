// Tüm kullanıcı durumu cihazda, IndexedDB'de tutulur.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Card } from 'ts-fsrs';
import type { Rung } from './types';

export type ExerciseKind =
  | 'recognize' // 1. Tanıdı: dinleyip anlamı seçti
  | 'recall' // 2. Hatırladı: Türkçe durumdan İngilizcesini söyledi
  | 'catch' // 3. Duydu: hızlı konuşmada yakaladı
  | 'use' // 4. Kullandı: yönlendirilmiş cümlede kullandı
  | 'spontaneous' // 5. Kendiliğinden: senaryoda istenmeden kullandı
  | 'blind' // 6. Kalıcı: habersiz testte hatırladı
  | 'review' // tekrar (ısınma)
  | 'pattern-meaning'
  | 'pattern-use'
  | 'natural' // Hangisi doğal? (tanıma kanıtı)
  | 'collocation' // Eşdizim (tanıma kanıtı)
  | 'error-hunt' // Hata avı: yanlış cümleyi düzelterek söyle (kullanım kanıtı)
  | 'own-life' // Kendi hayatından cümle, yapay zekâ değerlendirir (kullanım kanıtı)
  | 'explain' // Söylemeden anlat (basamak etkisi yok)
  | 'say-word' // Telaffuz: kelimeyi duyup söyle (basamak etkisi yok)
  | 'write'; // Yazarak cümle kurma, yapay zekâ değerlendirir (kullanım kanıtı)

export interface Attempt {
  at: string; // ISO
  kind: ExerciseKind;
  correct: boolean;
  helped: boolean;
  heard?: string;
}

export interface ErrorData {
  quote: string; // söylediğin
  better: string; // doğal hali
  whyTr: string;
  kind: string;
  tag?: string;
}

export interface ItemState {
  id: string;
  type: 'word' | 'pattern' | 'error';
  error?: ErrorData;
  rung: Rung;
  card: Card | null; // ilk gün sonunda oluşturulur
  introducedOn: string;
  lastSeen: string;
  spontaneousUses: number;
  attempts: Attempt[]; // son 40
}

export interface SessionRecord {
  id: string;
  day: string;
  kind: 'quick' | 'deep' | 'extra' | 'review' | 'patterns' | 'writing' | 'listening' | 'leveltest' | 'shadowing' | 'micro' | 'clip';
  startedAt: string;
  endedAt?: string;
  speakingMs: number;
  newItems: string[];
  reviewed: number;
  recallCorrect: number;
  recallTotal: number;
  rungUps: number;
  scenarioSkipped: boolean;
  scenarioId?: string;
  scenarioSuccess?: boolean;
  spontaneous?: string[];
  helpUsed: number;
  reportLines: string[];
}

export interface Settings {
  level: 'A1' | 'A2' | 'B1' | 'B2' | 'C1'; // konuşma seviyesi
  listenLevel?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1'; // dinleme seviyesi (yoksa konuşmayla aynı)
  listenRate?: number; // dinleme hızı tercihi (0.75 / 1 / 1.25)
  speakStep?: 1 | 2 | 3; // konuşma seviyesinin basamağı (B1-1, B1-2, B1-3)
  listenStep?: 1 | 2 | 3; // dinleme seviyesinin basamağı
  sfx: boolean;
  asr: 'whisper' | 'safari';
  live: boolean; // konuşurken canlı yazı (Whisper'a ara istekler)
  pron: boolean; // telaffuz değerlendirmesi (Gemini, sesin kendisi)
  micMode: 'hold' | 'tap';
  handsFree?: boolean; // sohbette eller serbest: susunca gönder, cevaptan sonra kendiliğinden dinle
  voice?: 'human' | 'device'; // seslendirme: insan sesi (Worker, Aura) ya da iPhone sesi; yoksa insan sesi
  accent: 'en-US' | 'en-GB' | 'en-AU' | 'en-IN';
  workerUrl: string;
  secret: string;
}

export const DEFAULT_SETTINGS: Settings = { level: 'A2', sfx: true, asr: 'whisper', live: true, pron: true, micMode: 'hold', accent: 'en-US', workerUrl: '', secret: '' };

export interface DayPlan {
  day: string;
  dayNumber: number; // kaçıncı gün (1'den)
  newIds: string[];
  introduced: string[];
  patternId: string;
  reducedLoad: boolean; // bekleyen tekrar > 80 → 5 yeni öğe
}

interface MetaMap {
  settings: Settings;
  plan: DayPlan;
  queue: string[]; // müfredattan çekilmiş ama henüz sunulmamış öğeler
  curriculumNext: number; // sıradaki müfredat günü (0'dan)
  dayCount: number;
  doneDays: string[];
  scenarioHistory: { id: string; base: string; day: string; success: boolean; twistOk?: boolean; help?: number }[];
  blindTests: { day: string; total: number; correct: number }[];
  customReview: { type: 'word' | 'pattern'; ids: string[] };
  pronIssues: Record<string, { count: number; heard: string; correct: string; ipa: string; at: string }>;
  listenHistory: import('./listening').ListenRecord[];
  levelTests: import('./placement').LevelTest[];
  focus: import('./weakness').Focus; // günün zayıf yön odağı
  levelLog: { day: string; speak: number; listen: number }[]; // günlük seviye kaydı
  weekSnapshots: import('./weekly').WeekSnapshot[];
  weekSeen: string; // açılan son haftalık raporun pazartesisi
  shadowHistory: import('./shadow').ShadowRecord[];
  microHistory: import('./micro').MicroRecord[];
  clips: import('./clips').Clip[];
  levelTrack: { speak: number[]; listen: number[] }; // test sonrası günlük sonuçlar (ince ayar)
  fluency: import('./fluency').FluencyRecord[]; // konuşma başına akıcılık ölçüleri
  buddy: import('./buddy').BuddyMemory; // serbest sohbet arkadaşının hafızası
  deck: import('./deck').Deck; // çevrilebilir kartlar
  retells: import('./retell').RetellRecord[]; // "Anlat bakalım" sonuçları
  diary: import('./diary').DiaryEntry[]; // Günün 1 dakikası
  pronCamp: import('./pronCamp').CampRecord[]; // Telaffuz kampı turları
  [audio: `diaryAudio:${string}`]: Blob; // günlük ses kaydı (yedeğe girmez)
}

export interface DrillCache {
  id: string;
  day: string; // üretildiği gün
  drills: unknown; // WordDrills | PatternDrills (drills.ts)
}

interface EBSchema extends DBSchema {
  items: { key: string; value: ItemState };
  drills: { key: string; value: DrillCache };
  sessions: { key: string; value: SessionRecord; indexes: { day: string } };
  meta: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<EBSchema>> | null = null;

export function db() {
  dbp ??= openDB<EBSchema>('englishbird', 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore('items', { keyPath: 'id' });
        const s = d.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('day', 'day');
        d.createObjectStore('meta');
      }
      // v2: yapay zekânın her gün ürettiği alıştırmalar
      if (oldVersion < 2) d.createObjectStore('drills', { keyPath: 'id' });
    },
  });
  return dbp;
}

export async function getMeta<K extends keyof MetaMap>(key: K): Promise<MetaMap[K] | undefined> {
  return (await (await db()).get('meta', key)) as MetaMap[K] | undefined;
}

export async function setMeta<K extends keyof MetaMap>(key: K, value: MetaMap[K]) {
  await (await db()).put('meta', value, key);
}

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await getMeta('settings')) ?? {}) };
}

export const getItem = async (id: string) => (await db()).get('items', id);
export const getDrillCache = async (id: string) => (await db()).get('drills', id);
export const putDrillCache = async (c: DrillCache) => (await db()).put('drills', c);
export const allItems = async () => (await db()).getAll('items');
export const putItem = async (item: ItemState) => (await db()).put('items', item);
export const deleteItem = async (id: string) => (await db()).delete('items', id);
export const putSession = async (s: SessionRecord) => (await db()).put('sessions', s);
export const allSessions = async () => (await db()).getAll('sessions');

// ---------- Yedek ----------

export async function exportAll() {
  const d = await db();
  const metaKeys = await d.getAllKeys('meta');
  const meta: Record<string, unknown> = {};
  // Ses kayıtları büyük ve JSON'a girmez: yedek dışında, cihazda kalır
  for (const k of metaKeys) if (!String(k).startsWith('diaryAudio:')) meta[String(k)] = await d.get('meta', k);
  return {
    app: 'englishbird',
    version: 1,
    exportedAt: new Date().toISOString(),
    items: await d.getAll('items'),
    sessions: await d.getAll('sessions'),
    meta,
  };
}

const reviveCard = (c: Card | null): Card | null =>
  c ? { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined } : null;

export async function importAll(data: Awaited<ReturnType<typeof exportAll>>) {
  if (data?.app !== 'englishbird') throw new Error('Bu dosya EnglishBird yedeği değil.');
  const d = await db();
  const tx = d.transaction(['items', 'sessions', 'meta'], 'readwrite');
  await Promise.all([tx.objectStore('items').clear(), tx.objectStore('sessions').clear()]);
  // Cihazdaki günlük ses kayıtları korunur (yedekte yoklar)
  for (const k of await tx.objectStore('meta').getAllKeys()) if (!String(k).startsWith('diaryAudio:')) await tx.objectStore('meta').delete(k);
  for (const it of data.items) await tx.objectStore('items').put({ ...it, card: reviveCard(it.card) });
  for (const s of data.sessions) await tx.objectStore('sessions').put(s);
  for (const [k, v] of Object.entries(data.meta)) await tx.objectStore('meta').put(v, k);
  await tx.done;
}
