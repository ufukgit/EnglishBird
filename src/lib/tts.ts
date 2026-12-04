// İnsan sesi: Worker'daki Deepgram Aura seslendirmesi. Üretilen ses cihazda (Cache Storage)
// saklanır; aynı cümle ikinci kez internetsiz ve kotasız çalar. Herhangi bir sorun olursa
// çağıran taraf iPhone sesine (speechSynthesis) döner.
import { fetchSpeech } from './api';
import type { Accent } from './voice';

/** Aksan başına Aura sesleri; konuşmacılar sırayla kadın/erkek dönüşümlü alır. */
const HUMAN: Partial<Record<Accent, string[]>> = {
  'en-US': ['asteria', 'orion', 'luna', 'arcas', 'stella', 'perseus', 'hera', 'zeus'],
  'en-GB': ['athena', 'helios'],
};

let enabled = false;
let offUntil = 0; // istek başarısız olunca bir süre doğrudan iPhone sesine geç

export function setHumanVoice(on: boolean) {
  enabled = on;
  offUntil = 0;
}

export const humanVoiceEnabled = () => enabled;

/** Bu aksan ve konuşmacı için insan sesi (yoksa null → iPhone sesi). */
export function humanVoiceFor(accent: Accent, speaker = 0): string | null {
  const list = HUMAN[accent];
  return enabled && list ? list[speaker % list.length] : null;
}

// ---------------------------------------------------------------------------
// Ses dosyası: önce cihaz önbelleği, sonra Worker. Aynı anda istenen aynı cümle tek istek olur.

const CACHE = 'eb-tts-v1';
const inflight = new Map<string, Promise<Blob | null>>();
const keyOf = (voice: string, text: string) => `https://tts.englishbird.local/${voice}/${encodeURIComponent(text)}`;
const norm = (t: string) => t.replace(/\s+/g, ' ').trim();

export interface HumanOpts {
  dynamic?: boolean; // sohbet cevabı gibi tekrar etmeyecek metin: sunucuda saklanmaz
  lite?: boolean; // kota dolunca daha sade sese (MeloTTS) düşebilir; çok konuşmacılı yerlerde false
}

async function openCache(): Promise<Cache | null> {
  try {
    return 'caches' in window ? await caches.open(CACHE) : null;
  } catch {
    return null;
  }
}

export function getSpeechAudio(text: string, voice: string, opts: HumanOpts = {}): Promise<Blob | null> {
  const t = norm(text);
  const key = keyOf(voice, t);
  const running = inflight.get(key);
  if (running) return running;
  const p = (async () => {
    const cache = await openCache();
    const hit = await cache?.match(key).catch(() => undefined);
    if (hit) return hit.blob();
    if (Date.now() < offUntil) return null;
    const got = await fetchSpeech({ text: t, voice, lite: opts.lite ?? true, store: !opts.dynamic });
    if (!got) {
      offUntil = Date.now() + 10 * 60_000;
      return null;
    }
    // MeloTTS yedeği kalıcı saklanmaz: ertesi gün Aura ile yeniden üretilsin.
    if (got.source !== 'melo' && !opts.dynamic) {
      await cache?.put(key, new Response(got.blob, { headers: { 'content-type': 'audio/mpeg' } })).catch(() => undefined);
    }
    return got.blob;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Sıradaki cümleleri önceden indirir (en fazla 3 istek aynı anda). */
export async function prefetchSpeech(items: { text: string; voice: string | null; opts?: HumanOpts }[]) {
  const todo = items.filter((i): i is { text: string; voice: string; opts?: HumanOpts } => !!i.voice);
  let next = 0;
  const worker = async () => {
    while (next < todo.length && Date.now() >= offUntil) {
      const i = todo[next++];
      await getSpeechAudio(i.text, i.voice, i.opts);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

// ---------------------------------------------------------------------------
// Oynatma: tek bir <audio> öğesi. iOS bir öğeyi ancak dokunuşla bir kez çaldıktan sonra
// serbest bırakır; ilk dokunuşta sessiz bir ses çalınarak öğe açılır. <audio> sessiz
// düğmesi açıkken de çalar (speechSynthesis çalmaz).

const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let el: HTMLAudioElement | null = null;
let playId = 0;
let finish: (() => void) | null = null;

function audioEl(): HTMLAudioElement {
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
  }
  return el;
}

if (typeof document !== 'undefined') {
  const unlock = () => {
    const a = audioEl();
    if (a.src && !a.src.startsWith('data:')) return;
    a.src = SILENT;
    a.play().catch(() => undefined);
  };
  document.addEventListener('touchend', unlock, { capture: true, once: true });
  document.addEventListener('click', unlock, { capture: true, once: true });
}

export function stopHuman() {
  playId++;
  if (el && !el.paused) el.pause();
  finish?.();
}

/**
 * İnsan sesiyle çalar. true: çaldı (ya da bu arada durduruldu); false: ses alınamadı →
 * çağıran iPhone sesine geçer.
 */
export async function playHuman(text: string, voice: string, rate = 1, opts: HumanOpts = {}): Promise<boolean> {
  stopHuman();
  const id = playId;
  const blob = await getSpeechAudio(text, voice, opts);
  if (id !== playId) return true; // bu arada durduruldu ya da başka cümle istendi
  if (!blob) return false;
  const a = audioEl();
  const url = URL.createObjectURL(blob);
  return new Promise<boolean>((resolve) => {
    let started = false;
    const done = (ok: boolean) => {
      clearTimeout(guard);
      a.onended = a.onerror = null;
      if (finish === end) finish = null;
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    const end = () => done(true);
    // Güvenlik: "ended" gelmezse tahmini süre sonunda devam et.
    const guard = setTimeout(end, (text.split(/\s+/).length * 600) / rate + 4000);
    finish = end;
    a.onended = end;
    a.onerror = () => {
      // Bozuk ses: önbellekten sil, bir dahakine yeniden indirilsin.
      void openCache().then((c) => c?.delete(keyOf(voice, norm(text))));
      done(started);
    };
    a.src = url;
    a.playbackRate = rate;
    a.play().then(
      () => (started = true),
      () => done(false), // iOS çalmaya izin vermedi
    );
  });
}
