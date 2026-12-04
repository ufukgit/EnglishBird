// Günün 1 dakikası: her gün bir konu, ~1 dk konuşma. Kısa düzeltme + doğal hali; hatalar tekrar kartı olur.
// Ses kaydı cihazda (meta `diaryAudio:<gün>`, yedeğe girmez): ilk kayıt hep, son 30 gün saklanır.
// Haftalık raporda ilk kayıt ile o haftanın son kaydı yan yana dinlenir.
import { sessionDay } from './day';
import { db, getMeta, setMeta } from './db';
import { saveCorrections } from './errors';
import { metrics, saveFluency, summarize, turnFluency } from './fluency';
import { chatJson } from './llm';
import { cleanFixes, markPauses, wordCount, type SpeechFix } from './retell';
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

/** Günlük konular (İngilizce soru + Türkçesi); güne göre sırayla döner. */
export const PROMPTS: [string, string][] = [
  ['How was your day today?', 'Bugün günün nasıldı?'],
  ['What did you eat today, and was it good?', 'Bugün ne yedin, güzel miydi?'],
  ['What was the best moment of your day?', 'Günün en güzel anı neydi?'],
  ['Did anything annoy you today? What happened?', 'Bugün seni sinirlendiren bir şey oldu mu?'],
  ['Who did you talk to today?', 'Bugün kimle konuştun?'],
  ['What are you planning to do tomorrow?', 'Yarın ne yapmayı planlıyorsun?'],
  ['Describe the place you are in right now.', 'Şu an bulunduğun yeri anlat.'],
  ['What did you do this morning?', 'Bu sabah ne yaptın?'],
  ['Tell me about something new you learned recently.', 'Son zamanlarda öğrendiğin yeni bir şeyi anlat.'],
  ['How are you feeling right now, and why?', 'Şu an nasıl hissediyorsun, neden?'],
  ['What is something you are looking forward to?', 'Dört gözle beklediğin bir şey ne?'],
  ['Tell me about a problem you solved this week.', 'Bu hafta çözdüğün bir sorunu anlat.'],
  ['What did you watch, read or listen to today?', 'Bugün ne izledin, okudun ya da dinledin?'],
  ['Describe your evening routine.', 'Akşam rutinini anlat.'],
  ['What would make tomorrow a great day?', 'Yarını harika bir gün ne yapar?'],
  ['Tell me about the weather today and how it affected you.', 'Bugünkü havayı ve seni nasıl etkilediğini anlat.'],
  ['What is something you did today that you are proud of?', 'Bugün gurur duyduğun bir şey yaptın mı?'],
  ['Did you buy anything today? Tell me about it.', 'Bugün bir şey aldın mı? Anlat.'],
  ['Describe someone you saw today.', 'Bugün gördüğün birini anlat.'],
  ['What is on your mind these days?', 'Bu aralar aklında ne var?'],
  ['Tell me about your work or studies today.', 'Bugünkü işini ya da dersini anlat.'],
  ['What did you do last weekend?', 'Geçen hafta sonu ne yaptın?'],
  ['If you had a free day tomorrow, what would you do?', 'Yarın boş bir günün olsa ne yapardın?'],
  ['What is a small thing that made you smile recently?', 'Son zamanlarda seni gülümseten küçük bir şey?'],
  ['Tell me about a conversation you had today.', 'Bugün yaptığın bir konuşmayı anlat.'],
  ['What did you cook or would you like to cook this week?', 'Bu hafta ne pişirdin ya da ne pişirmek isterdin?'],
  ['How did you get around today? Walk, bus, car?', 'Bugün nasıl bir yerden bir yere gittin?'],
  ['What is something you want to change in your routine?', 'Rutininde değiştirmek istediğin bir şey?'],
  ['Tell me about a mistake you made recently and what you learned.', 'Yakın zamanda yaptığın bir hatayı ve ne öğrendiğini anlat.'],
  ['What did you do to relax today?', 'Bugün rahatlamak için ne yaptın?'],
];

export const promptFor = (day: string, skip = 0): [string, string] => {
  const n = Math.floor(Date.parse(day) / 86400000) + skip;
  return PROMPTS[((n % PROMPTS.length) + PROMPTS.length) % PROMPTS.length];
};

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
