// EnglishBird Worker — tek kullanıcılı ince ara katman.
//  POST /api/chat          LLM zinciri (Groq → Gemini → OpenRouter → Workers AI)
//  POST /api/transcribe    Ses → metin (Groq Whisper, iPhone B planı)
//  POST /api/tts           Metin → insan sesi MP3 (Workers AI Deepgram Aura; günlük bütçe aşılınca MeloTTS), KV önbellekli
//  POST /api/clip          YouTube kesiti → transkript + Türkçe sorular (Gemini videoyu doğrudan izler; olmazsa
//                          YouTube altyazısı döner, sorular uygulamada metinden üretilir)
//  GET/PUT /api/backup     Tüm yerel verinin yedeği (KV); her gün ayrı kopya (40 gün), küçülmede eskisi saklanır
//  GET  /api/backups       Bulut yedeklerinin listesi (tarih, öğe sayısı); GET /api/backup?key=… biri
//  GET  /api/health        Teşhis: hangi anahtarlar kurulu (değerleri değil), bugünkü seslendirme kullanımı
//  GET  /api/push/key      VAPID genel anahtarı
//  POST /api/push/subscribe Bildirim aboneliğini kaydeder
//  POST /api/session-done  O günün oturumu bitti → kalan hatırlatmalar gönderilmez
//  cron 17–22 UTC          İstanbul 20:00–01:00 saat başı hatırlatma

import { sendEmptyPush, sendEmptyPushDetailed, type Vapid } from './push';

export interface Env {
  STORE: KVNamespace;
  AI: Ai;
  APP_ORIGIN: string;
  APP_SECRET: string;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_MODEL: string;
  GEMINI_MODEL: string;
  GEMINI_LITE_MODEL: string;
  OPENROUTER_MODEL: string;
  WORKERS_AI_MODEL: string;
  WHISPER_MODEL: string;
  TTS_MODEL?: string;
  TTS_DAILY_CHARS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
}

type Purpose = 'turn' | 'analysis' | 'content';

interface ChatRequest {
  purpose?: Purpose;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  stream?: boolean;
  json?: boolean;
  temperature?: number;
  max_tokens?: number;
}

interface Provider {
  name: string;
  call: (req: ChatRequest) => Promise<Response>;
}

// ---------------------------------------------------------------------------

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    try {
      if (!authorized(request, env)) return json({ error: 'unauthorized' }, 401, cors);

      const route = `${request.method} ${url.pathname}`;
      switch (route) {
        case 'POST /api/chat':
          return withCors(await chat(env, (await request.json()) as ChatRequest), cors);
        case 'POST /api/transcribe':
          return withCors(await transcribe(env, request), cors);
        case 'POST /api/pronounce':
          return withCors(await pronounce(env, request), cors);
        case 'POST /api/tts':
          return withCors(await tts(env, request), cors);
        case 'POST /api/clip':
          return withCors(await clip(env, request), cors);
        case 'GET /api/backup': {
          const key = url.searchParams.get('key');
          const data = await env.STORE.get(key && /^backup(-prev|:[\w:.-]+)$/.test(key) ? key : 'backup');
          return new Response(data ?? 'null', { headers: { ...cors, 'content-type': 'application/json' } });
        }
        case 'PUT /api/backup':
          return json(await putBackup(env, await request.text()), 200, cors);
        case 'GET /api/backups':
          return json(await listBackups(env), 200, cors);
        case 'GET /api/health':
          return json(await health(env), 200, cors);
        case 'GET /api/push/key':
          return json({ key: (await getVapid(env)).publicKey }, 200, cors);
        case 'POST /api/push/test': {
          const sub = await env.STORE.get('push-sub');
          if (!sub) return json({ error: 'no subscription' }, 400, cors);
          const { delay } = (await request.json().catch(() => ({}))) as { delay?: number };
          // Uygulama ön plandayken iOS bildirimi göstermeyebilir: istenirse birkaç saniye bekle.
          if (delay) await scheduler.wait(Math.min(delay, 20) * 1000);
          const r = await sendEmptyPushDetailed(JSON.parse(sub), await getVapid(env));
          return json(r, 200, cors);
        }
        case 'POST /api/push/subscribe': {
          const body = await request.text();
          const sub = JSON.parse(body) as { endpoint?: string };
          if (!sub.endpoint) return json({ error: 'invalid subscription' }, 400, cors);
          await env.STORE.put('push-sub', body);
          return json({ ok: true, host: new URL(sub.endpoint).host }, 200, cors);
        }
        case 'POST /api/session-done': {
          const { date } = (await request.json()) as { date?: string };
          const day = date ?? sessionDay(new Date());
          await env.STORE.put(`done:${day}`, '1', { expirationTtl: 60 * 60 * 48 });
          return json({ ok: true, day }, 200, cors);
        }
        default:
          return json({ error: 'not found' }, 404, cors);
      }
    } catch (e) {
      return json({ error: String((e as Error).message ?? e) }, 500, cors);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const day = sessionDay(new Date());
    if (await env.STORE.get(`done:${day}`)) return;
    const sub = await env.STORE.get('push-sub');
    if (!sub) return;
    const status = await sendEmptyPush(JSON.parse(sub), await getVapid(env));
    if (status === 404 || status === 410) await env.STORE.delete('push-sub');
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------
// Teşhis: anahtarların yalnızca var/yok bilgisi; değerler asla dönmez.

async function health(env: Env) {
  const day = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    keys: { groq: !!env.GROQ_API_KEY, gemini: !!env.GEMINI_API_KEY, openrouter: !!env.OPENROUTER_API_KEY },
    models: { chat: env.GROQ_MODEL, gemini: env.GEMINI_MODEL, whisper: env.WHISPER_MODEL, tts: env.TTS_MODEL || '@cf/deepgram/aura-1' },
    tts: { usedToday: Number((await env.STORE.get(`tts-chars:${day}`)) ?? 0), budget: Number(env.TTS_DAILY_CHARS ?? 5000) },
    push: !!(await env.STORE.get('push-sub')),
    origin: env.APP_ORIGIN,
  };
}

// ---------------------------------------------------------------------------
// Yedek. Ana kopya ("backup") her seferinde yenilenir; ayrıca:
//  - backup-prev: bir önceki kopya,
//  - backup:YYYY-MM-DD: o günün son kopyası (40 gün saklanır) → silinme fark edilmezse bile eski günler durur,
//  - backup:keep:<zaman>: yeni yedekte öğe sayısı yarıdan fazla düştüyse (veri silinmiş olabilir) eski ana
//    kopya 120 gün ayrıca saklanır.

interface BackupMeta {
  at: string;
  items: number;
  sessions: number;
  bytes: number;
}

function backupMeta(body: string): BackupMeta {
  let items = 0;
  let sessions = 0;
  try {
    const j = JSON.parse(body) as { items?: unknown[]; sessions?: unknown[] };
    items = j.items?.length ?? 0;
    sessions = j.sessions?.length ?? 0;
  } catch {
    /* sayılamadı */
  }
  return { at: new Date().toISOString(), items, sessions, bytes: body.length };
}

async function putBackup(env: Env, body: string) {
  const meta = backupMeta(body);
  const prev = await env.STORE.getWithMetadata<BackupMeta>('backup');
  let kept = false;
  if (prev.value) {
    const old = prev.metadata ?? backupMeta(prev.value);
    if (old.items >= 20 && meta.items < old.items / 2) {
      await env.STORE.put(`backup:keep:${old.at}`, prev.value, { metadata: old, expirationTtl: 60 * 60 * 24 * 120 });
      kept = true;
    }
    await env.STORE.put('backup-prev', prev.value, { metadata: old });
  }
  await env.STORE.put('backup', body, { metadata: meta });
  await env.STORE.put(`backup:${meta.at.slice(0, 10)}`, body, { metadata: meta, expirationTtl: 60 * 60 * 24 * 40 });
  return { ok: true, bytes: body.length, items: meta.items, kept };
}

async function listBackups(env: Env) {
  const out: (BackupMeta & { key: string })[] = [];
  for (const key of ['backup', 'backup-prev']) {
    const r = await env.STORE.getWithMetadata<BackupMeta>(key, 'stream');
    if (r.value) {
      await r.value.cancel();
      if (r.metadata) out.push({ key, ...r.metadata });
    }
  }
  let cursor: string | undefined;
  do {
    const page = await env.STORE.list<BackupMeta>({ prefix: 'backup:', cursor });
    for (const k of page.keys) if (k.metadata) out.push({ key: k.name, ...k.metadata });
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

// ---------------------------------------------------------------------------
// VAPID anahtarları: gizli değişken olarak verilmediyse ilk kullanımda üretilip KV'de saklanır.

async function getVapid(env: Env): Promise<Vapid> {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK) {
    return { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(env.VAPID_PRIVATE_JWK), subject: env.APP_ORIGIN };
  }
  const stored = await env.STORE.get('vapid');
  if (stored) {
    const v = JSON.parse(stored) as { publicKey: string; privateJwk: JsonWebKey };
    return { ...v, subject: env.APP_ORIGIN };
  }
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer);
  const privateJwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey;
  let bin = '';
  for (const b of raw) bin += String.fromCharCode(b);
  const publicKey = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await env.STORE.put('vapid', JSON.stringify({ publicKey, privateJwk }));
  return { publicKey, privateJwk, subject: env.APP_ORIGIN };
}

// ---------------------------------------------------------------------------
// Oturum günü (İstanbul, UTC+3). 00:00–05:59 arası önceki güne sayılır,
// böylece 00:00 ve 01:00 hatırlatmaları önceki günün oturumuna aittir.

export function sessionDay(now: Date): string {
  const ist = new Date(now.getTime() + 3 * 3600_000);
  if (ist.getUTCHours() < 6) ist.setUTCDate(ist.getUTCDate() - 1);
  return ist.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// LLM zinciri

function providers(env: Env, purpose: Purpose): Provider[] {
  const groq = env.GROQ_API_KEY
    ? openAiCompatible('groq', 'https://api.groq.com/openai/v1', env.GROQ_API_KEY, env.GROQ_MODEL)
    : null;
  const gemini = env.GEMINI_API_KEY
    ? openAiCompatible(
        'gemini',
        'https://generativelanguage.googleapis.com/v1beta/openai',
        env.GEMINI_API_KEY,
        env.GEMINI_MODEL,
      )
    : null;
  const geminiLite = env.GEMINI_API_KEY
    ? openAiCompatible(
        'gemini-lite',
        'https://generativelanguage.googleapis.com/v1beta/openai',
        env.GEMINI_API_KEY,
        env.GEMINI_LITE_MODEL,
      )
    : null;
  const openrouter = env.OPENROUTER_API_KEY
    ? openAiCompatible('openrouter', 'https://openrouter.ai/api/v1', env.OPENROUTER_API_KEY, env.OPENROUTER_MODEL)
    : null;
  const workersAi = workersAiProvider(env);

  // Analiz: Gemini Flash'ın günlük az sayıdaki isteği burada harcanır.
  const order =
    purpose === 'analysis'
      ? [gemini, groq, geminiLite, openrouter, workersAi]
      : purpose === 'content'
        ? [geminiLite, groq, gemini, openrouter, workersAi]
        : [groq, geminiLite, openrouter, workersAi];
  return order.filter((p): p is Provider => p !== null);
}

function openAiCompatible(name: string, base: string, key: string, model: string): Provider {
  return {
    name,
    call: (req) =>
      fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: req.messages,
          stream: req.stream ?? false,
          temperature: req.temperature ?? 0.7,
          max_tokens: req.max_tokens ?? 700,
          ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        }),
      }),
  };
}

// Workers AI kendi biçimiyle döner; OpenAI biçimine çevrilir. Akış yerine tek parça.
function workersAiProvider(env: Env): Provider {
  return {
    name: 'workers-ai',
    call: async (req) => {
      const out = (await env.AI.run(env.WORKERS_AI_MODEL as keyof AiModels, {
        messages: req.messages,
        max_tokens: req.max_tokens ?? 700,
      } as never)) as { response?: string; choices?: { message?: { content?: string } }[] };
      const content = out.response ?? out.choices?.[0]?.message?.content ?? '';
      if (req.stream) {
        const chunk = JSON.stringify({ choices: [{ delta: { content } }] });
        return new Response(`data: ${chunk}\n\ndata: [DONE]\n\n`, {
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      return Response.json({ choices: [{ message: { role: 'assistant', content } }] });
    },
  };
}

/** "gemini: 429 {...}" → "gemini:429" (virgülle) */
export function fallbackTag(errors: string[]): string {
  return errors
    .map((e) => {
      const m = /^([\w.-]+): (\d{3})?/.exec(e);
      return m ? `${m[1]}:${m[2] ?? 'err'}` : 'err';
    })
    .join(',')
    .slice(0, 200);
}

async function chat(env: Env, req: ChatRequest): Promise<Response> {
  if (!Array.isArray(req.messages) || req.messages.length === 0) {
    return json({ error: 'messages required' }, 400);
  }
  const errors: string[] = [];
  for (const p of providers(env, req.purpose ?? 'turn')) {
    try {
      const res = await p.call(req);
      if (res.ok) {
        const headers = new Headers(res.headers);
        headers.set('x-provider', p.name);
        // Kota göstergesi: önce denenip başarısız olanlar (ör. "gemini:429") ve Groq'un kalan günlük isteği
        if (errors.length) headers.set('x-fallback', fallbackTag(errors));
        const left = res.headers.get('x-ratelimit-remaining-requests');
        if (p.name === 'groq' && left) headers.set('x-quota-left', left);
        headers.delete('content-length');
        return new Response(res.body, { status: 200, headers });
      }
      errors.push(`${p.name}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    } catch (e) {
      errors.push(`${p.name}: ${String(e)}`);
    }
  }
  return json({ error: 'all providers failed', details: errors }, 502);
}

// Ses → metin. Önce Groq Whisper, olmazsa Workers AI Whisper. Sade bir JSON döner:
// { text, words: [{word, start, end}], noSpeech: 0..1, provider }
// Telaffuz değerlendirmesi: ses + hedef cümle → Gemini (sesi doğrudan dinler).
// Yazıya dökme (Whisper) yanlış telaffuzu doğru kelimeye çevirdiği için ses gerekir.
const PRONOUNCE_PROMPT = (target: string, accent: string) => `You are a strict but kind pronunciation coach for a Turkish speaker learning English.
Listen to the audio. The learner was trying to say exactly: "${target}"
Compare what you HEAR with standard ${accent} pronunciation, word by word.

Flag only real, audible problems a native listener would notice: wrong vowel, wrong stress, th→t/s/d, w↔v, missing or added final consonant, silent letters pronounced (e.g. the "l" in "walk"), Turkish-style vowel insertion, "-ious/-tion" endings, etc.
Also list words from the target that were missing or replaced, and extra words that were added.

For each problem give:
- word: the target word
- heard: how it actually sounded, written with Turkish letters (e.g. "deliışıs")
- correct: a Turkish-friendly respelling of the right pronunciation with the stressed syllable in CAPITALS (e.g. "dı-LI-şıs")
- ipa: standard IPA
- tipTr: one short practical tip in Turkish (mouth/tongue/stress)

Return ONLY JSON:
{"score": 0-100, "problems": [{"word": "", "heard": "", "correct": "", "ipa": "", "tipTr": ""}], "missing": ["..."], "extra": ["..."], "summaryTr": "one short Turkish sentence"}
If the audio is silent or unclear, return {"score": 0, "problems": [], "missing": [], "extra": [], "summaryTr": "Ses anlaşılamadı."}`;

async function pronounce(env: Env, request: Request): Promise<Response> {
  if (!env.GEMINI_API_KEY) return json({ error: 'GEMINI_API_KEY missing' }, 500);
  const form = await request.formData();
  const file = form.get('file') as File | null;
  const target = String(form.get('target') ?? '').slice(0, 300);
  const accent = String(form.get('accent') ?? 'American');
  if (!file || !target) return json({ error: 'file and target required' }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const body = JSON.stringify({
    contents: [{ parts: [{ inline_data: { mime_type: file.type || 'audio/wav', data: btoa(bin) } }, { text: PRONOUNCE_PROMPT(target, accent) }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
  });
  const errors: string[] = [];
  // Önce Flash-Lite (günlük kota yüksek), olmazsa Flash
  for (const model of [env.GEMINI_LITE_MODEL, env.GEMINI_MODEL]) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    if (res.ok) {
      const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      try {
        const start = text.indexOf('{');
        const out = JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));
        return json({ ...out, provider: model, ...(errors.length ? { fallback: fallbackTag(errors) } : {}) });
      } catch {
        errors.push(`${model}: cevap okunamadı`);
        continue;
      }
    }
    errors.push(`${model}: ${res.status} ${(await res.text()).slice(0, 150)}`);
  }
  return json({ error: 'pronounce failed', details: errors }, 502);
}

// ---------------------------------------------------------------------------
// Dizi/film kesiti: Gemini YouTube bağlantısını (yalnız verilen aralığı) izleyip alıştırma üretir.

const CLIP_PROMPT = (start: number, end: number) => `You are preparing a listening exercise for a Turkish learner of English from a video clip
(the part of the video between ${start}s and ${end}s).

Return ONLY JSON:
{"ok": true,
 "title": "short Turkish title of the scene (max 5 words)",
 "cefr": "A2|B1|B2|C1 (how hard the speech is to understand: speed, accents, slang, overlap)",
 "task": "one short Turkish sentence: what to listen for",
 "lines": [{"t": <start second of the line, absolute time in the whole video>, "s": "A", "text": "exact English words"}],
 "questions": [{"q": "Turkish question", "options": ["correct answer in Turkish", "wrong", "wrong"]}],
 "dictation": <index in lines of one clearly spoken line with 6-14 words>,
 "vocab": {"english word or phrase": "Turkish meaning"}}

Rules:
- Transcribe only English speech inside the range, verbatim (keep "gonna", fillers, false starts). One speaker letter per voice (A, B, C...).
- 2 or 3 questions: one about the gist or the speakers' attitude/intention, one about a detail (number, name, place, reason).
  Wrong options must be plausible and ideally mentioned in the clip. The correct option is ALWAYS first.
- vocab: up to 8 items, only B1+ words, idioms or slang that appear in the clip.
- If you cannot watch the video, or there is almost no English speech in the range, return {"ok": false, "reason": "short Turkish explanation"}.`;

const CLIP_MAX = 600; // tek istekte en çok 10 dk (uygulama uzun aralığı parçalara böler)

/** Gemini hata cevabını kısa Türkçe açıklamaya çevirir. */
function geminiReason(status: number, body: string): string {
  const b = body.toLowerCase();
  if (status === 429 || b.includes('resource_exhausted') || b.includes('quota')) return 'Gemini ücretsiz kotası doldu (dakikalık ya da günlük).';
  if (b.includes('private') || b.includes('not accessible') || b.includes('unavailable') || b.includes('permission'))
    return 'Video yapay zekâya kapalı (gizli, yaş sınırlı ya da bölge kısıtlı olabilir).';
  if (status === 400 && (b.includes('too long') || b.includes('token'))) return 'Aralık yapay zekâ için çok uzun.';
  if (status === 403 || status === 401) return 'Gemini anahtarı geçersiz ya da yetkisiz.';
  if (status >= 500) return 'Gemini şu an yanıt vermiyor.';
  return `Gemini hatası (${status}).`;
}

async function clip(env: Env, request: Request): Promise<Response> {
  const { videoId, start, end } = (await request.json()) as { videoId?: string; start?: number; end?: number };
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return json({ ok: false, reason: 'Geçersiz video.' }, 400);
  const s = Math.max(0, Math.floor(start ?? 0));
  const e = Math.max(s + 5, Math.min(s + CLIP_MAX, Math.ceil(end ?? s + 60)));
  const errors: string[] = [];
  const reasons: string[] = [];

  if (env.GEMINI_API_KEY) {
    const body = JSON.stringify({
      contents: [
        {
          parts: [
            { fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}` }, videoMetadata: { startOffset: `${s}s`, endOffset: `${e}s` } },
            { text: CLIP_PROMPT(s, e) },
          ],
        },
      ],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2, mediaResolution: 'MEDIA_RESOLUTION_LOW' },
    });
    // Önce Flash (transkript doğruluğu önemli), olmazsa Flash-Lite. Kota/sunucu hatasında bir kez bekleyip yeniden dene.
    models: for (const model of [env.GEMINI_MODEL, env.GEMINI_LITE_MODEL]) {
      for (let attempt = 0; attempt < 2; attempt++) {
        let res: Response;
        try {
          res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
          });
        } catch (err) {
          errors.push(`${model}: ${String(err)}`);
          continue models;
        }
        if (res.ok) {
          const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
          const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
          try {
            const out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { ok?: boolean; reason?: string };
            if (out.ok === false) {
              reasons.push(out.reason ?? 'Yapay zekâ videoyu izleyemedi.');
              errors.push(`${model}: ok=false ${out.reason ?? ''}`);
              break models; // model videoyu göremediğini söylüyor: diğer model de büyük olasılıkla göremez
            }
            return json({ ...out, provider: model, ...(errors.length ? { fallback: fallbackTag(errors) } : {}) });
          } catch {
            errors.push(`${model}: cevap okunamadı (${j.candidates?.[0]?.finishReason ?? '?'})`);
            continue models;
          }
        }
        const t = await res.text();
        errors.push(`${model}: ${res.status} ${t.slice(0, 200)}`);
        reasons.push(geminiReason(res.status, t));
        if ((res.status === 429 || res.status >= 500) && attempt === 0) {
          await scheduler.wait(res.status === 429 ? 6000 : 2000);
          continue;
        }
        continue models;
      }
    }
  } else reasons.push('Sunucuda Gemini anahtarı yok.');

  // Yedek: YouTube'un kendi altyazısı (varsa). Sorular uygulamada metinden üretilir.
  let captions: { t: number; text: string }[] = [];
  let duration: number | undefined;
  try {
    const c = await youtubeCaptions(videoId, s, e);
    captions = c.lines;
    duration = c.duration;
    if (!captions.length) errors.push(`captions: ${c.note}`);
  } catch (err) {
    errors.push(`captions: ${String(err)}`);
  }
  return json({ ok: false, reason: [...new Set(reasons)].join(' ') || 'Video izlenemedi.', details: errors, captions, duration }, 200);
}

// ---------------------------------------------------------------------------
// YouTube altyazısı (İngilizce; elle yazılmış olan önce, yoksa otomatik). Android istemcisi gibi
// oynatıcı bilgisini ister, altyazı dosyasını (XML) okur ve aralıktaki satırları cümlelere toplar.

export async function youtubeCaptions(videoId: string, start: number, end: number): Promise<{ lines: { t: number; text: string }[]; duration?: number; note: string }> {
  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip' },
    body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en', gl: 'US' } }, videoId }),
  });
  if (!res.ok) return { lines: [], note: `player ${res.status}` };
  const j = (await res.json()) as {
    playabilityStatus?: { status?: string; reason?: string };
    videoDetails?: { lengthSeconds?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { baseUrl: string; languageCode?: string; kind?: string }[] } };
  };
  const duration = Number(j.videoDetails?.lengthSeconds) || undefined;
  const tracks = (j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).filter((t) => t.languageCode?.startsWith('en'));
  const track = tracks.find((t) => t.kind !== 'asr') ?? tracks[0];
  if (!track) return { lines: [], duration, note: `no english captions (${j.playabilityStatus?.status ?? '?'} ${j.playabilityStatus?.reason ?? ''})` };
  const xr = await fetch(track.baseUrl.replace(/&fmt=[^&]*/g, ''));
  if (!xr.ok) return { lines: [], duration, note: `timedtext ${xr.status}` };
  const cues = parseTimedText(await xr.text());
  return { lines: mergeCues(cues.filter((c) => c.t >= start - 0.5 && c.t < end), track.kind === 'asr'), duration, note: `${cues.length} cues` };
}

const decodeXml = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ')
    .trim();

/** İki biçim: <text start="1.2" dur="2">…</text> ve srv3 <p t="1200" d="2000">…</p> */
export function parseTimedText(xml: string): { t: number; d: number; text: string }[] {
  const out: { t: number; d: number; text: string }[] = [];
  for (const m of xml.matchAll(/<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g)) out.push({ t: +m[1], d: +(m[2] ?? 0), text: decodeXml(m[3]) });
  if (!out.length) for (const m of xml.matchAll(/<p t="(\d+)"(?: d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g)) out.push({ t: +m[1] / 1000, d: +(m[2] ?? 0) / 1000, text: decodeXml(m[3]) });
  return out.filter((c) => c.text && !/^\[.*\]$/.test(c.text)); // [Music], [Applause]
}

/** Otomatik altyazı parçalarını cümlelere toplar (noktalama, 1,2 sn+ boşluk ya da 16 kelime). */
export function mergeCues(cues: { t: number; d: number; text: string }[], asr: boolean): { t: number; text: string }[] {
  const out: { t: number; text: string }[] = [];
  let cur: { t: number; text: string; end: number } | null = null;
  for (const c of cues) {
    const gap = cur ? c.t - cur.end : 0;
    const words = cur ? cur.text.split(' ').length : 0;
    if (cur && (!asr || /[.!?]["']?$/.test(cur.text) || gap > 1.2 || words >= 16)) {
      out.push({ t: cur.t, text: cur.text });
      cur = null;
    }
    if (!cur) cur = { t: c.t, text: c.text, end: c.t + c.d };
    else {
      cur.text += ' ' + c.text;
      cur.end = c.t + c.d;
    }
  }
  if (cur) out.push({ t: cur.t, text: cur.text });
  return out.map((l) => ({ t: Math.round(l.t * 10) / 10, text: l.text.replace(/^- /, '') }));
}

async function transcribe(env: Env, request: Request): Promise<Response> {
  const form = await request.formData();
  const file = form.get('file') as File | null;
  if (!file) return json({ error: 'file missing' }, 400);
  const language = (form.get('language') as string) || 'en';
  const errors: string[] = [];

  if (env.GROQ_API_KEY) {
    const out = new FormData();
    out.set('file', file);
    out.set('model', env.WHISPER_MODEL);
    out.set('language', language);
    out.set('response_format', 'verbose_json');
    out.set('temperature', '0');
    out.append('timestamp_granularities[]', 'word');
    out.append('timestamp_granularities[]', 'segment');
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: out,
    });
    if (res.ok) {
      const j = (await res.json()) as {
        text?: string;
        words?: { word: string; start: number; end: number }[];
        segments?: { no_speech_prob?: number }[];
      };
      const probs = (j.segments ?? []).map((x) => x.no_speech_prob ?? 0);
      const left = res.headers.get('x-ratelimit-remaining-requests');
      return json({ text: (j.text ?? '').trim(), words: j.words ?? [], noSpeech: probs.length ? Math.min(...probs) : 1, provider: 'groq', ...(left ? { left: Number(left) } : {}) });
    }
    errors.push(`groq: ${res.status} ${(await res.text()).slice(0, 150)}`);
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const out = (await env.AI.run('@cf/openai/whisper-large-v3-turbo' as keyof AiModels, {
      audio: btoa(bin),
      language,
    } as never)) as { text?: string; words?: { word: string; start: number; end: number }[] };
    return json({ text: (out.text ?? '').trim(), words: out.words ?? [], noSpeech: 0, provider: 'workers-ai', ...(errors.length ? { fallback: fallbackTag(errors) } : {}) });
  } catch (e) {
    errors.push(`workers-ai: ${String(e)}`);
  }
  return json({ error: 'transcription failed', details: errors }, 502);
}

// ---------------------------------------------------------------------------

function authorized(request: Request, env: Env): boolean {
  const h = request.headers.get('authorization') ?? '';
  return !!env.APP_SECRET && h === `Bearer ${env.APP_SECRET}`;
}

// ---------------------------------------------------------------------------
// Seslendirme. Workers AI ücretsiz kotası günde 10.000 nöron (00:00 UTC'de sıfırlanır) ve
// Whisper/LLM yedekleriyle ortak. Aura-1 ≈ 1,36 nöron/karakter → günlük karakter bütçesi
// (TTS_DAILY_CHARS, varsayılan 5000) dolunca yalnızca tek sesli istekler (lite) MeloTTS'e düşer
// (≈ 19 nöron/dakika). Üretilen Aura sesi KV'de saklanır: aynı cümle bir daha kota harcamaz.

const AURA_VOICES = new Set(['angus', 'asteria', 'arcas', 'orion', 'orpheus', 'athena', 'luna', 'zeus', 'perseus', 'helios', 'hera', 'stella']);

interface TtsRequest {
  text?: string;
  voice?: string;
  lite?: boolean; // bütçe dolunca MeloTTS kabul (tek konuşmacılı yerler)
  store?: boolean; // false: sunucuda saklama (sohbet cevapları gibi tekrar etmeyen metin)
}

async function tts(env: Env, request: Request): Promise<Response> {
  const req = (await request.json()) as TtsRequest;
  const text = (req.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  if (!text) return json({ error: 'empty text' }, 400);
  const model = env.TTS_MODEL || '@cf/deepgram/aura-1';
  const voice = req.voice && AURA_VOICES.has(req.voice) ? req.voice : 'asteria';
  const key = `tts:${model.split('/').pop()}:${voice}:${await sha256(text)}`;
  const hit = await env.STORE.get(key, 'arrayBuffer');
  if (hit) return audioResponse(hit, 'cache');

  const errors: string[] = [];
  const day = new Date().toISOString().slice(0, 10);
  const usedKey = `tts-chars:${day}`;
  const used = Number((await env.STORE.get(usedKey)) ?? 0);
  if (used + text.length <= Number(env.TTS_DAILY_CHARS ?? 5000)) {
    try {
      const out = await env.AI.run(model as keyof AiModels, { text, speaker: voice, encoding: 'mp3' } as never);
      const buf = await audioBytes(out);
      await env.STORE.put(usedKey, String(used + text.length), { expirationTtl: 60 * 60 * 48 });
      if (req.store !== false) await env.STORE.put(key, buf);
      return audioResponse(buf, 'aura');
    } catch (e) {
      errors.push(`aura: ${String(e)}`);
    }
  } else errors.push('aura: daily budget used');

  if (req.lite) {
    try {
      const out = await env.AI.run('@cf/myshell-ai/melotts' as keyof AiModels, { prompt: text, lang: 'en' } as never);
      return audioResponse(await audioBytes(out), 'melo');
    } catch (e) {
      errors.push(`melo: ${String(e)}`);
    }
  }
  return json({ error: 'tts unavailable', errors }, 503);
}

/** Workers AI ses çıktısı modele göre akış, bayt dizisi, base64 metin ya da {audio} olabilir. */
async function audioBytes(out: unknown): Promise<ArrayBuffer> {
  let buf: ArrayBuffer | null = null;
  if (out instanceof ReadableStream) buf = await new Response(out).arrayBuffer();
  else if (out instanceof ArrayBuffer) buf = out;
  else if (ArrayBuffer.isView(out)) buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  else if (out instanceof Response) buf = await out.arrayBuffer();
  else {
    const b64 = typeof out === 'string' ? out : (out as { audio?: unknown } | null)?.audio;
    if (typeof b64 === 'string') buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
  }
  if (!buf || buf.byteLength < 200) throw new Error('empty audio');
  return buf;
}

function audioResponse(buf: ArrayBuffer, source: string): Response {
  return new Response(buf, { headers: { 'content-type': 'audio/mpeg', 'x-tts-source': source } });
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function corsHeaders(env: Env, request: Request): Record<string, string> {
  const origin = request.headers.get('origin') ?? '';
  const allowed = origin === env.APP_ORIGIN || origin.startsWith('http://localhost');
  return {
    'access-control-allow-origin': allowed ? origin : env.APP_ORIGIN,
    'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-expose-headers': 'x-provider, x-tts-source, x-fallback, x-quota-left',
    vary: 'origin',
  };
}

function withCors(res: Response, cors: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...extra, 'content-type': 'application/json' },
  });
}
