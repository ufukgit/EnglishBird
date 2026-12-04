// Günün 1 dakikası: her gün bir konu, ~1 dk konuşma. Kısa düzeltme + doğal hali; hatalar tekrar kartı olur.
// Ses kaydı cihazda (meta `diaryAudio:<gün>`, yedeğe girmez): ilk kayıt hep, son 30 gün saklanır.
// Haftalık raporda ilk kayıt ile o haftanın son kaydı yan yana dinlenir.
import { sessionDay } from './day';
import { db, getMeta, setMeta } from './db';
import { saveCorrections } from './errors';
import { metrics, saveFluency, summarize, turnFluency } from './fluency';
import { chatJson } from './llm';
import { cleanFixes, markPauses, wordCount, type SpeechFix } from './speechText';
import type { Cefr } from './types';
import type { HeardResult } from './voice';

export interface DiaryEntry {
  day: string;
  at: string;
  prompt: string;
  transcript: string;
  words: number;
  sec: number;
  wpm: number | null;
  pauses: number | null; // 1,5 sn üstü sessizlik (ölçülebildiyse)
  corrections: SpeechFix[];
  natural: string;
  goodTr: string;
  audio: boolean;
}

export { PROMPTS, promptFor } from './diaryPrompts';

const audioKey = (day: string) => `diaryAudio:${day}` as const;
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

export async function diaryEntries(): Promise<DiaryEntry[]> {
  return (await getMeta('diary')) ?? [];
}

export async function diaryDoneToday(): Promise<boolean> {
  const today = sessionDay();
  return (await diaryEntries()).some((e) => e.day === today);
}

export async function diaryAudio(day: string): Promise<Blob | undefined> {
  return getMeta(audioKey(day));
}

export async function evaluateDiary(o: { prompt: string; cefr: Cefr; heard: HeardResult }): Promise<Pick<DiaryEntry, 'corrections' | 'natural' | 'goodTr'>> {
  const prompt = `You are a friendly English speaking coach for a Turkish learner (CEFR ${o.cefr}). Every day the learner speaks for about one minute about a question, like a voice diary.

Question: ${o.prompt}
What they said (speech-to-text; [pause Ns] marks long silences):
${markPauses(o.heard)}

Rules
- corrections: at most 3, the most useful ones (meaning-breaking > unnatural > small grammar). quote = their exact words; better = corrected; whyTr = one short Turkish sentence. Ignore speech-to-text artefacts, fillers and pause marks.
- natural: what they said, retold the way a fluent speaker would say it — same content and first person, similar length, about one level above ${o.cefr}.
- goodTr: one concrete thing they did well, in Turkish, max 12 words. Empty if nothing — do not flatter.

Return ONLY JSON: {"corrections":[{"quote":"","better":"","whyTr":"","kind":"grammar|vocab|naturalness"}],"natural":"","goodTr":""}`;
  const r = await chatJson<{ corrections?: unknown; natural?: unknown; goodTr?: unknown }>([{ role: 'user', content: prompt }], 'analysis', 900);
  return {
    corrections: cleanFixes(r.corrections),
    natural: typeof r.natural === 'string' ? r.natural.trim() : '',
    goodTr: typeof r.goodTr === 'string' ? r.goodTr.trim() : '',
  };
}

/** Bugünün kaydını yazar (aynı gün yeniden kaydedilirse değiştirir). Dönüş: kayıt ve eklenen hata kartı sayısı. */
export async function saveDiary(o: { prompt: string; heard: HeardResult; fb: Pick<DiaryEntry, 'corrections' | 'natural' | 'goodTr'> }): Promise<{ entry: DiaryEntry; added: number }> {
  const day = sessionDay();
  const tf = turnFluency(o.heard);
  const fl = summarize('diary', [{ help: 0, fl: tf }]);
  if (fl) await saveFluency(fl);
  const entry: DiaryEntry = {
    day,
    at: new Date().toISOString(),
    prompt: o.prompt,
    transcript: o.heard.transcript.trim(),
    words: wordCount(o.heard.transcript),
    sec: Math.round(o.heard.durationMs / 1000),
    wpm: fl ? metrics([fl]).wpm : null,
    pauses: tf.pauses,
    ...o.fb,
    audio: !!o.heard.audio,
  };
  const all = (await diaryEntries()).filter((e) => e.day !== day);
  await setMeta('diary', [...all, entry].slice(-400));
  if (o.heard.audio) await setMeta(audioKey(day), o.heard.audio);
  await pruneAudio(day);
  const added = await saveCorrections(o.fb.corrections);
  return { entry, added };
}

/** İlk kaydın sesi hep kalır; diğerleri 30 günden eskiyse silinir. */
async function pruneAudio(today: string) {
  const first = (await diaryEntries()).find((e) => e.audio)?.day;
  const d = await db();
  const cutoff = addDays(today, -30);
  for (const k of await d.getAllKeys('meta')) {
    const key = String(k);
    if (!key.startsWith('diaryAudio:')) continue;
    const day = key.slice('diaryAudio:'.length);
    if (day !== first && day < cutoff) await d.delete('meta', k);
  }
}

/** Haftalık karşılaştırma: ilk sesli kayıt ve `until` gününe kadarki son sesli kayıt (ikisi farklıysa). */
export async function firstAndLatest(until: string): Promise<{ first: DiaryEntry; latest: DiaryEntry } | null> {
  const withAudio = (await diaryEntries()).filter((e) => e.audio && e.day <= until).sort((a, b) => a.day.localeCompare(b.day));
  if (withAudio.length < 2) return null;
  const first = withAudio[0];
  const latest = withAudio[withAudio.length - 1];
  if (!(await diaryAudio(first.day)) || !(await diaryAudio(latest.day))) return null;
  return { first, latest };
}

/** Blob'u çalar; bitince/başka çalınınca durur. */
let current: HTMLAudioElement | null = null;
export function playBlob(b: Blob, onEnd?: () => void) {
  stopBlob();
  const url = URL.createObjectURL(b);
  const a = new Audio(url);
  current = a;
  a.onended = () => {
    URL.revokeObjectURL(url);
    if (current === a) current = null;
    onEnd?.();
  };
  void a.play().catch(() => onEnd?.());
}
export function stopBlob() {
  if (current) {
    current.pause();
    current.onended?.(new Event('ended'));
  }
  current = null;
}
