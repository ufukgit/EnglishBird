// Seviye: 15 basamak (A1-1 … C1-3), konuşma ve dinleme ayrı.
// Test uyarlamalıdır: her görevin bir zorluğu var; başarıya göre tahmin (θ) güncellenir
// ve bir sonraki görev, tahmini %75 başarıyla yapabileceğin zorlukta seçilir.
// Test sonrası da günlük sonuçlar izlenir: başarı uzun süre %88'in üstündeyse bir basamak çıkar,
// %60'ın altındaysa bir basamak iner. Böylece görevler %70–80 başarı bandında kalır.
import levelSpeakTpl from '../../content/prompts/level-speak.md?raw';
import { getMeta, getSettings, setMeta, type Settings } from './db';
import { sessionDay } from './day';
import { chatJson, fill } from './llm';
import { loadListening, listenHistory, type ListeningItem, type ListenRecord } from './listening';
import type { Cefr } from './types';

export type Band = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export const BANDS: Band[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
export const MAX_STEP = BANDS.length * 3 - 1; // 14 = C1-3
export type Skill = 'speak' | 'listen';

export const stepLabel = (i: number) => {
  const c = Math.max(0, Math.min(MAX_STEP, Math.round(i)));
  return `${BANDS[Math.floor(c / 3)]}-${(c % 3) + 1}`;
};
export const parseStep = (label: string): number | null => {
  const m = /^(A1|A2|B1|B2|C1|C2)\s*-?\s*([123])?$/i.exec(label.trim());
  if (!m) return null;
  const b = BANDS.indexOf(m[1].toUpperCase() as Band);
  if (b < 0) return MAX_STEP; // C2 → tavan
  return b * 3 + (m[2] ? +m[2] - 1 : 1);
};
const clampStep = (x: number) => Math.max(0, Math.min(MAX_STEP, x));

/** Ayarlardaki seviye + basamak → 0..14 */
export function currentStep(st: Settings, skill: Skill): number {
  const band = skill === 'speak' ? st.level : (st.listenLevel ?? st.level);
  const sub = skill === 'speak' ? st.speakStep : (st.listenStep ?? st.speakStep);
  return BANDS.indexOf(band) * 3 + ((sub ?? 2) - 1);
}

export function withStep(st: Settings, skill: Skill, i: number): Settings {
  const c = clampStep(Math.round(i));
  const band = BANDS[Math.floor(c / 3)];
  const sub = ((c % 3) + 1) as 1 | 2 | 3;
  return skill === 'speak' ? { ...st, level: band, speakStep: sub } : { ...st, listenLevel: band, listenStep: sub };
}

/**
 * Seçicilere: bir üst / bir alt seviyeden ne kadar sık görev gelsin (küçük = sık).
 * Basamak 3'te üst seviye sık gelir (zorlama), basamak 1'de alt seviye (sağlamlaştırma).
 */
export function neighbourBias(sub: number | undefined) {
  const s = sub ?? 2;
  return { up: s === 3 ? 0.5 : s === 2 ? 2 : 3.5, down: s === 1 ? 0.5 : s === 2 ? 3 : 5 };
}

// ---------------------------------------------------------------------------
// Uyarlamalı tahmin (Rasch modeli, Bayesçi): θ ile aynı zorluktaki görevde beklenen başarı %75.
// Her cevaptan sonra tüm cevaplar birlikte değerlendirilir (geniş bir ön kabulle);
// sonraki görev yeni tahmine göre seçilir. Kısmi başarı (0..1) da kullanılır.

const OFFSET = Math.log(3); // logistic(OFFSET) = 0.75
const SLOPE = 1.3;
export const expected = (theta: number, d: number) => 1 / (1 + Math.exp(-SLOPE * (theta - d) - OFFSET));

/** Sıradaki görevin hedef zorluğu: ilk üç görevde başarılıysan yukarı yokla, sonra tahmine otur. */
export const aimFor = (theta: number, n: number, lastScore: number | null) => theta + (n < 3 && (lastScore ?? 1) >= 0.7 ? 2 : 0.3);
export const PRIOR_SPREAD = 6;

export interface Response {
  d: number;
  score: number;
}

/** Ön kabul (start, geniş) + cevaplar → θ'nın sonsal ortalaması (0..14). */
export function estimateTheta(start: number, responses: Response[], spread = PRIOR_SPREAD): number {
  let sw = 0;
  let st = 0;
  for (let t = -1; t <= MAX_STEP + 1; t += 0.1) {
    let ll = -((t - start) ** 2) / (2 * spread * spread);
    for (const r of responses) {
      const p = Math.min(0.995, Math.max(0.005, expected(t, r.d)));
      ll += r.score * Math.log(p) + (1 - r.score) * Math.log(1 - p);
    }
    const w = Math.exp(ll);
    sw += w;
    st += w * t;
  }
  return clampStep(st / sw);
}

// ---------------------------------------------------------------------------
// Dinleme görevleri: metnin seviyesi + hız, gürültü, aksan, uzunluk → basamak içi zorluk

export function listeningDifficulty(x: ListeningItem): number {
  const base = BANDS.indexOf(x.cefr as Band) * 3 + 1;
  let adj = 0;
  if (x.speed === 'slow') adj -= 0.6;
  if (x.speed === 'fast') adj += 0.6;
  if (x.noise !== 'none') adj += 0.4;
  if (x.lines.some((l) => l.accent !== 'en-US')) adj += 0.3;
  const words = x.lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  if (words > 110) adj += 0.3;
  if (words < 45) adj -= 0.3;
  return Math.max(base - 1, Math.min(base + 1, base + adj));
}

/** Bir dinlemenin 0..1 başarısı: sorular ağırlıklı, dikte ikinci; ikinci dinleyiş biraz düşürür. */
export function listenScore(r: ListenRecord): number {
  const q = r.qTotal ? r.qFirst / r.qTotal : 0;
  const d = r.dictWords ? (r.dictWords - r.dictMissed) / r.dictWords : 0;
  const s = 0.6 * q + 0.4 * d;
  return +(r.listens > 1 ? s * 0.88 : s).toFixed(3);
}

export async function nextListening(theta: number, used: string[], seen: Set<string>): Promise<ListeningItem | null> {
  const LISTENING = await loadListening();
  const pool = LISTENING.filter((x) => !used.includes(x.id));
  if (!pool.length) return null;
  const usedDomains = new Set(LISTENING.filter((x) => used.includes(x.id)).map((x) => x.domain));
  const cost = (x: ListeningItem) => Math.abs(listeningDifficulty(x) - theta) + (seen.has(x.id) ? 0.7 : 0) + (usedDomains.has(x.domain) ? 0.4 : 0) + Math.random() * 0.35;
  return pool.sort((a, b) => cost(a) - cost(b))[0];
}

// ---------------------------------------------------------------------------
// Konuşma görevleri: 15 basamağın her birinde iki görev

export interface SpeakTask {
  id: string;
  d: number; // 0..14
  tr: string; // ne yapacağın (Türkçe)
  q: string; // duyacağın soru / replik
  expect: string; // hedef seviyede iyi cevap (değerlendirici için)
  role?: boolean; // canlandırma
}

export const SPEAK_TASKS: SpeakTask[] = [
  { id: 'T00a', d: 0, tr: 'Kendini tanıt: adın ve nerelisin.', q: "Hi! What's your name, and where are you from?", expect: 'Name and origin in two short correct sentences.' },
  { id: 'T00b', d: 0, tr: 'Ailenden kısaca bahset.', q: 'Tell me about your family.', expect: 'Two or three very simple sentences: who is in the family, maybe ages or jobs.' },
  { id: 'T01a', d: 1, tr: 'Sabah kahvaltıda ne yersin, ne içersin?', q: 'What do you usually eat and drink for breakfast?', expect: 'Simple present, a few food words, linked with "and".' },
  { id: 'T01b', d: 1, tr: 'Bugün ne giydiğini ve havayı söyle.', q: "What are you wearing today? And what's the weather like?", expect: 'Clothes and colours, weather word, simple sentences.' },
  { id: 'T02a', d: 2, tr: 'Evini anlat: kaç oda var, en çok hangisini seviyorsun?', q: 'Can you describe your home?', expect: 'There is / there are, rooms, one preference with a simple reason.' },
  { id: 'T02b', d: 2, tr: 'Hafta sonları genelde ne yaparsın?', q: 'What do you usually do at the weekend?', expect: 'Routine with frequency words (usually, sometimes), 3–4 linked sentences.' },
  { id: 'T03a', d: 3, tr: 'Dün ne yaptın? Üç şey söyle.', q: 'What did you do yesterday?', expect: 'Past simple (regular and irregular) for three actions, sequencing words (then, after that).' },
  { id: 'T03b', d: 3, tr: 'En sevdiğin yemek ne, neden seviyorsun?', q: "What's your favourite food, and why do you like it?", expect: 'Preference plus a reason with "because", a little description.' },
  { id: 'T04a', d: 4, tr: 'Kafedesin: kahve ve tatlı sipariş et, fiyatı sor.', q: 'Hi there! What can I get you?', expect: 'Polite request (Can I have / I would like), size or option, asks the price.', role: true },
  { id: 'T04b', d: 4, tr: 'İşe ya da okula nasıl gidiyorsun, ne kadar sürüyor?', q: 'How do you get to work or school, and how long does it take?', expect: 'Transport, time expressions, maybe a small problem (traffic).' },
  { id: 'T05a', d: 5, tr: 'Son tatilini anlat: nereye gittin, ne yaptın, nasıldı?', q: 'Tell me about your last holiday.', expect: 'Connected past narrative, places and activities, a simple opinion.' },
  { id: 'T05b', d: 5, tr: 'Arkadaşını cumartesi bir plana davet et: ne, nerede, saat kaçta.', q: 'So, any plans for Saturday?', expect: 'Invitation (Would you like to / How about), place and time, future arrangement.', role: true },
  { id: 'T06a', d: 6, tr: 'Otel odanda bir sorun var. Resepsiyona anlat ve çözüm iste.', q: 'Front desk, how can I help you?', expect: 'Explains a problem clearly, polite request, asks what will happen next.', role: true },
  { id: 'T06b', d: 6, tr: 'Gelecek yıl için bir planını ve nedenini anlat.', q: 'What are your plans for next year?', expect: 'Going to / will / hope to, reasons, some detail and linking (so, because, but).' },
  { id: 'T07a', d: 7, tr: 'Yakında izlediğin bir film ya da diziyi anlat. Tavsiye eder misin?', q: 'Tell me about a film or series you watched recently. Would you recommend it?', expect: 'Short plot summary, opinion with reasons, recommendation.' },
  { id: 'T07b', d: 7, tr: 'Şehrinde yaşamanın bir iyi, bir kötü yanını anlat.', q: "What's it like living in your city?", expect: 'Pros and cons with examples, comparison, linking words.' },
  { id: 'T08a', d: 8, tr: 'Başına gelen bir sorunu ve nasıl çözdüğünü anlat.', q: 'Tell me about a time something went wrong and how you dealt with it.', expect: 'Past narrative with past continuous/perfect, feelings, outcome, what they learned.' },
  { id: 'T08b', d: 8, tr: 'Kursun tarihi sana uymuyor. Değiştirmek istediğini söyle ve nedenini açıkla.', q: 'Hello, this is the course office. How can I help?', expect: 'Explains situation, gives reasons, suggests alternatives, polite negotiation.', role: true },
  { id: 'T09a', d: 9, tr: 'Evden çalışmanın bir artısı, bir eksisi; sonra kendi fikrin.', q: 'Do you think working from home is a good idea?', expect: 'Balanced view, clear position, supporting examples, discourse markers (on the other hand).' },
  { id: 'T09b', d: 9, tr: 'Fişin yok ama ürünü iade etmek istiyorsun. Görevliyi ikna et.', q: "I'm sorry, we can't accept returns without a receipt.", expect: 'Persuasion, alternatives (card statement, exchange), stays polite under pressure.', role: true },
  { id: 'T10a', d: 10, tr: 'Sosyal medya gençleri nasıl etkiliyor? Örnek ver.', q: 'How do you think social media affects young people?', expect: 'Develops an argument with examples, cause and effect, hedging.' },
  { id: 'T10b', d: 10, tr: 'Ev arkadaşın gece geç saatte gürültü yapıyor. Kırmadan konuş, çözüm öner.', q: 'Hey, you wanted to talk to me about something?', expect: 'Tactful complaint, softening language, concrete compromise.', role: true },
  { id: 'T11a', d: 11, tr: 'Şehir merkezlerinde araba yasaklanmalı mı? Karşı görüşü de ele al.', q: "Some people say cars should be banned from city centres. What's your view?", expect: 'Argues a position, concedes and rebuts the opposite view, precise vocabulary.' },
  { id: 'T11b', d: 11, tr: 'İş görüşmesindesin: en büyük zayıf yönün ne, nasıl geliştiriyorsun?', q: 'What would you say is your biggest weakness?', expect: 'Honest but strategic answer, concrete example, development steps, professional register.', role: true },
  { id: 'T12a', d: 12, tr: 'Yapay zekâ işleri yok mu edecek, dönüştürecek mi? Gerekçelendir.', q: 'Will artificial intelligence destroy jobs or transform them?', expect: 'Nuanced argument, speculation (might, is likely to), examples from sectors, clear conclusion.' },
  { id: 'T12b', d: 12, tr: 'Müdürün projeyi iptal etmek istiyor. Riskleri kabul et ama devam etmesi için ikna et.', q: "Honestly, I think we should cancel the project. It's too risky.", expect: 'Acknowledges risk, reframes, proposes mitigation, persuasive and diplomatic.', role: true },
  { id: 'T13a', d: 13, tr: 'Kitle turizmi yerel halk için nimet mi, külfet mi? Ekonomi, kültür, çevre.', q: 'Is mass tourism a blessing or a curse for local communities?', expect: 'Well-structured multi-angle discussion, sophisticated linking, idiomatic range.' },
  { id: 'T13b', d: 13, tr: 'Arkadaşın "başarı tamamen şans" diyor. İnce ayrımlı bir cevap ver.', q: "Let's face it, success is mostly luck, isn't it?", expect: 'Partially agrees, distinguishes factors, uses examples and hedging naturally.', role: true },
  { id: 'T14a', d: 14, tr: 'Dört günlük çalışma haftası gelmeli mi? Kanıtlar, ödünleşimler ve senin tavrın.', q: 'Should governments introduce a four-day working week? Talk me through the trade-offs.', expect: 'Precise, flexible, well-organised argument with trade-offs, conditionals and a reasoned stance.' },
  { id: 'T14b', d: 14, tr: 'Ülkendeki eğitimde neyi değiştirirdin ve bunu nasıl uygulardın?', q: 'If you could change one thing about the education system in your country, what would it be, and how would you make it happen?', expect: 'Hypothetical structures, detailed implementation, anticipates objections, wide vocabulary.' },
];

export function nextSpeakTask(theta: number, used: string[]): SpeakTask | null {
  const pool = SPEAK_TASKS.filter((t) => !used.includes(t.id));
  if (!pool.length) return null;
  const cost = (t: SpeakTask) => Math.abs(t.d - theta) + Math.random() * 0.4;
  return pool.sort((a, b) => cost(a) - cost(b))[0];
}

export interface SpeakJudgement {
  estimate: number | null; // 0..14
  score: number; // 0..1, hedef seviyeye göre
  weak: string[];
  noteTr: string;
  ai: boolean;
}

const CONNECTORS = /\b(because|but|so|although|however|which|who|when|while|if|whereas|though|unless|therefore|instead|actually|whether|since)\b/g;

/** Yapay zekâ yoksa kaba tahmin: uzunluk, çeşitlilik, bağlaçlar, akıcılık. */
export function heuristicJudge(task: SpeakTask, transcript: string, ms: number): SpeakJudgement {
  const words = transcript.toLowerCase().match(/[a-z']+/g) ?? [];
  if (words.length < 3) return { estimate: 0, score: 0, weak: ['task'], noteTr: 'Cevap çok kısa kaldı.', ai: false };
  const uniq = new Set(words).size;
  const conn = (transcript.toLowerCase().match(CONNECTORS) ?? []).length;
  const long = words.filter((w) => w.length >= 7).length / words.length;
  const wpm = ms > 0 ? words.length / (ms / 60000) : 80;
  let est = Math.log2(words.length) * 1.4 + Math.min(conn, 6) * 0.55 + long * 10 + (uniq / words.length) * 2 + (wpm > 95 ? 1 : wpm < 55 ? -1 : 0) - 3.5;
  est = clampStep(est);
  return { estimate: +est.toFixed(1), score: +expected(est, task.d).toFixed(2), weak: [], noteTr: '', ai: false };
}

export async function judgeSpeech(task: SpeakTask, transcript: string, ms: number): Promise<SpeakJudgement> {
  const words = transcript.trim().split(/\s+/).filter(Boolean).length;
  if (words < 3) return heuristicJudge(task, transcript, ms);
  const seconds = Math.max(1, Math.round(ms / 1000));
  try {
    const r = await chatJson<{ estimate?: string; score?: number; weak?: string[]; noteTr?: string }>(
      [
        {
          role: 'user',
          content: fill(levelSpeakTpl, {
            target: stepLabel(task.d),
            task: task.tr,
            question: task.q,
            expect: task.expect,
            transcript: transcript.trim(),
            seconds,
            wpm: Math.round(words / (seconds / 60)),
          }),
        },
      ],
      'analysis',
      220,
    );
    const est = r.estimate ? parseStep(r.estimate) : null;
    const score = typeof r.score === 'number' ? Math.max(0, Math.min(1, r.score)) : est != null ? expected(est, task.d) : 0.5;
    return { estimate: est, score, weak: (r.weak ?? []).slice(0, 2), noteTr: r.noteTr ?? '', ai: true };
  } catch {
    return heuristicJudge(task, transcript, ms);
  }
}

/** Konuşma sonucu: uyarlamalı θ ile değerlendiricinin basamak tahminlerinin ortancası birleşir. */
export function finalSpeak(theta: number, estimates: number[]) {
  if (!estimates.length) return Math.round(theta);
  const s = [...estimates].sort((a, b) => a - b);
  const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return clampStep(Math.round((theta + med) / 2));
}

// ---------------------------------------------------------------------------
// Kayıt

export interface LevelTest {
  day: string;
  at: string;
  speak?: number;
  listen?: number;
  ai: boolean;
  weak: string[]; // konuşmada en sık görülen zayıflıklar
}

export async function levelTests(): Promise<LevelTest[]> {
  return (await getMeta('levelTests')) ?? [];
}

export async function saveLevelTest(t: LevelTest) {
  await setMeta('levelTests', [...(await levelTests()), t].slice(-50));
  let st = await getSettings();
  if (t.speak != null) st = withStep(st, 'speak', t.speak);
  if (t.listen != null) st = withStep(st, 'listen', t.listen);
  await setMeta('settings', st);
  await setMeta('levelTrack', { speak: [], listen: [] });
  await logLevels();
}

/** Son test 28 günden eskiyse (ya da hiç yoksa) yeniden test öner. */
export async function testDue(): Promise<boolean> {
  const t = (await levelTests()).at(-1);
  if (!t) return true;
  return (Date.parse(sessionDay()) - Date.parse(t.day)) / 86400000 >= 28;
}

// ---------------------------------------------------------------------------
// Günlük ince ayar: son 6 sonucun ortalaması %88+ → bir basamak yukarı; %60 altı → bir basamak aşağı.

export async function trackPractice(skill: Skill, score: number): Promise<{ moved: -1 | 0 | 1; label: string }> {
  const tr = (await getMeta('levelTrack')) ?? { speak: [], listen: [] };
  const list = [...tr[skill], Math.max(0, Math.min(1, score))].slice(-6);
  let st = await getSettings();
  let moved: -1 | 0 | 1 = 0;
  if (list.length >= 6) {
    const mean = list.reduce((a, b) => a + b, 0) / list.length;
    const cur = currentStep(st, skill);
    if (mean >= 0.88 && cur < MAX_STEP) moved = 1;
    else if (mean < 0.6 && cur > 0) moved = -1;
    if (moved) {
      st = withStep(st, skill, cur + moved);
      await setMeta('settings', st);
      await logLevels();
    }
  }
  await setMeta('levelTrack', { ...tr, [skill]: moved ? [] : list });
  return { moved, label: stepLabel(currentStep(st, skill)) };
}

/** Dinleme geçmişindeki görülen metinler (testte tekrar etmemek için). */
export async function seenListening(): Promise<Set<string>> {
  return new Set((await listenHistory()).map((r) => r.id));
}

export const cefrOf = (i: number) => BANDS[Math.floor(clampStep(Math.round(i)) / 3)] as Cefr;

// ---------------------------------------------------------------------------
// Seviye günlüğü: her gün ve her değişimde bir kayıt (haftalık raporda değişim için)

export async function logLevels() {
  const st = await getSettings();
  const day = sessionDay();
  const log = (await getMeta('levelLog')) ?? [];
  const entry = { day, speak: currentStep(st, 'speak'), listen: currentStep(st, 'listen') };
  await setMeta('levelLog', [...log.filter((e) => e.day !== day), entry].slice(-400));
}
