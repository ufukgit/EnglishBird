// Kota göstergesi: ücretsiz servislerin bugünkü kullanımı. Sayım cihazda (localStorage), Worker'a
// fazladan yazma yok. Worker her cevapta hangi servisin cevap verdiğini (x-provider / provider) ve
// önce denenip başarısız olanları (x-fallback / fallback, ör. "gemini:429") bildirir.
// Gün UTC'ye göre (Gemini'nin günlük kotası Pasifik gece yarısında, Groq'unki kayan 24 saatte yenilenir:
// sayılar yaklaşıktır).

export type Service = 'groq' | 'gemini' | 'gemini-lite' | 'openrouter' | 'workers-ai' | 'whisper' | 'whisper-cf';

export interface DayUsage {
  day: string;
  req: Partial<Record<Service, number>>;
  tok: Partial<Record<Service, number>>; // tahmini token (girdi karakteri / 4 + cevap payı)
  audioSec: number; // Whisper'a giden ses (saniye, tahmini)
  limited: Partial<Record<Service, string>>; // bugün kota hatası (429) alınan son an
  left: Partial<Record<Service, number>>; // servisin bildirdiği kalan günlük istek
}

/** Bilinen ücretsiz sınırlar (Groq belgeleri, 2026). Gemini'ninki hesaba göre değişir: AI Studio'da görünür. */
export const LIMITS: Partial<Record<Service, { req?: number; tok?: number; audioSec?: number }>> = {
  groq: { req: 1000, tok: 200_000 },
  whisper: { req: 2000, audioSec: 28_800 },
};

export const SERVICE_TR: Record<Service, string> = {
  groq: 'Groq (sohbet)',
  gemini: 'Gemini Flash (analiz, kesit)',
  'gemini-lite': 'Gemini Flash-Lite (içerik, telaffuz)',
  openrouter: 'OpenRouter (yedek)',
  'workers-ai': 'Cloudflare AI (son yedek)',
  whisper: 'Groq Whisper (ses tanıma)',
  'whisper-cf': 'Cloudflare Whisper (yedek)',
};

const KEY = 'eb-usage';
const today = () => new Date().toISOString().slice(0, 10);

function load(): DayUsage[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as DayUsage[];
  } catch {
    return [];
  }
}

function update(f: (u: DayUsage) => void) {
  try {
    const all = load();
    let u = all.find((x) => x.day === today());
    if (!u) {
      u = { day: today(), req: {}, tok: {}, audioSec: 0, limited: {}, left: {} };
      all.push(u);
    }
    f(u);
    localStorage.setItem(KEY, JSON.stringify(all.slice(-14)));
  } catch {
    /* depolama yok */
  }
}

export function usageToday(): DayUsage {
  return load().find((x) => x.day === today()) ?? { day: today(), req: {}, tok: {}, audioSec: 0, limited: {}, left: {} };
}

/** Worker'ın sağlayıcı/model adını servise çevirir. */
export function serviceOf(name: string, kind: 'chat' | 'audio' = 'chat'): Service | null {
  const n = name.toLowerCase();
  if (kind === 'audio') return n === 'groq' ? 'whisper' : n === 'workers-ai' ? 'whisper-cf' : null;
  if (n.startsWith('gemini')) return n.includes('lite') ? 'gemini-lite' : 'gemini';
  if (n === 'groq' || n === 'openrouter' || n === 'workers-ai') return n;
  return null;
}

/** "gemini:429,groq:503" → kota hatası (429) alan servisler işaretlenir. */
function noteFallback(u: DayUsage, fallback: string | null | undefined, kind: 'chat' | 'audio') {
  for (const part of (fallback ?? '').split(',')) {
    const [name, status] = part.split(':');
    const s = name && serviceOf(name, kind);
    if (s && status === '429') u.limited[s] = new Date().toISOString();
  }
}

export function trackChat(provider: string | null, inputChars: number, maxTokens: number, fallback: string | null, left: string | null) {
  update((u) => {
    noteFallback(u, fallback, 'chat');
    const s = provider ? serviceOf(provider) : null;
    if (!s) return;
    u.req[s] = (u.req[s] ?? 0) + 1;
    // Cevap uzunluğu bilinmiyor: üst sınırın yarısı kadar say
    u.tok[s] = (u.tok[s] ?? 0) + Math.round(inputChars / 4 + maxTokens / 2);
    if (left && !Number.isNaN(+left)) u.left[s] = +left;
  });
}

export function trackAudio(provider: string | undefined, seconds: number, fallback?: string, left?: number) {
  update((u) => {
    noteFallback(u, fallback, 'audio');
    const s = provider ? serviceOf(provider, 'audio') : null;
    if (!s) return;
    u.req[s] = (u.req[s] ?? 0) + 1;
    if (s === 'whisper') u.audioSec += Math.max(1, Math.round(seconds));
    if (left != null) u.left[s] = left;
  });
}

/** Gemini doğrudan (telaffuz, kesit): model adı ve başarısız denemeler */
export function trackGemini(model: string | undefined, fallback?: string) {
  update((u) => {
    noteFallback(u, fallback, 'chat');
    const s = model ? serviceOf(model) : null;
    if (s) u.req[s] = (u.req[s] ?? 0) + 1;
  });
}

/** Kota hatası istek başarısızken de görülür (ör. kesit: hiçbir model cevap vermedi) */
export function trackFailure(details: string[] | undefined) {
  if (!details?.length) return;
  update((u) =>
    noteFallback(
      u,
      details.map((d) => (/^([\w.-]+): (\d{3})/.exec(d) ?? []).slice(1).join(':')).join(','),
      'chat',
    ),
  );
}
