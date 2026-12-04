// Worker /api/clip: Gemini başarı, kota hatasında yeniden deneme, başarısızlıkta YouTube altyazısı yedeği.
import worker, { fallbackTag, mergeCues, parseTimedText } from '../worker/src/index';

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail++;
    console.error(`✗ ${name}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
  }
};

// Altyazı biçimleri
eq('xml text', parseTimedText('<transcript><text start="1.5" dur="2">Hi &amp; hello</text><text start="4" dur="1">[Music]</text></transcript>'), [{ t: 1.5, d: 2, text: 'Hi & hello' }]);
eq('srv3', parseTimedText('<timedtext><body><p t="12000" d="1500">where were</p><p t="13500" d="900"><s>you</s> &#39;last&#39;</p></body></timedtext>'), [
  { t: 12, d: 1.5, text: 'where were' },
  { t: 13.5, d: 0.9, text: "you 'last'" },
]);
eq('asr birleştirme', mergeCues([{ t: 0, d: 1, text: 'where were you' }, { t: 1, d: 1, text: 'last night' }, { t: 4, d: 1, text: 'I was working' }], true), [
  { t: 0, text: 'where were you last night' },
  { t: 4, text: 'I was working' },
]);
eq('elle altyazı satır satır', mergeCues([{ t: 0, d: 1, text: 'Hi.' }, { t: 1, d: 1, text: 'Hello.' }], false).length, 2);

// Sahte ağ
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let handler: Handler = () => new Response('', { status: 500 });
const calls: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  calls.push(url.replace(/\?key=.*/, '').replace(/https:\/\/[^/]+/, ''));
  return handler(url, init);
}) as typeof fetch;
(globalThis as unknown as { scheduler: { wait: (ms: number) => Promise<void> } }).scheduler = { wait: async () => undefined };

const env = { STORE: {}, APP_SECRET: 's', APP_ORIGIN: 'https://app', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'flash', GEMINI_LITE_MODEL: 'lite' } as never;
const clip = async (body: object) =>
  (await (await worker.fetch(new Request('https://w/api/clip', { method: 'POST', headers: { authorization: 'Bearer s' }, body: JSON.stringify(body) }), env, {} as never)).json()) as Record<string, unknown>;
const gem = (obj: object) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200 });

// 1) Başarılı; aralık 10 dakikayla sınırlanır
let sent: { contents: { parts: { videoMetadata?: { endOffset: string } }[] }[] } | null = null;
handler = (url, init) => ((sent = JSON.parse(String(init?.body))), gem({ ok: true, title: 'x', lines: [] }));
let r = await clip({ videoId: 'abcdefghijk', start: 0, end: 5000 });
eq('başarı', [r.ok, r.provider], [true, 'flash']);
eq('10 dk sınırı', sent!.contents[0].parts[0].videoMetadata!.endOffset, '600s');

// 2) Flash 429 iki kez → Lite başarılı
calls.length = 0;
handler = (url) => (url.includes('/flash:') ? new Response('{"error":{"status":"RESOURCE_EXHAUSTED"}}', { status: 429 }) : gem({ ok: true, title: 'y', lines: [] }));
r = await clip({ videoId: 'abcdefghijk', start: 0, end: 60 });
eq('kota → yeniden dene → lite', [r.provider, calls.filter((c) => c.includes('flash:')).length], ['lite', 2]);

// 3) İkisi de başarısız → altyazı yedeği + Türkçe sebep + süre
handler = (url) => {
  if (url.includes('generativelanguage')) return new Response('{"error":{"message":"The video is not accessible"}}', { status: 400 });
  if (url.includes('/player'))
    return new Response(JSON.stringify({ videoDetails: { lengthSeconds: '754' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=x&fmt=srv3', languageCode: 'en', kind: 'asr' }] } } }), { status: 200 });
  if (url.includes('timedtext')) return new Response('<transcript><text start="10" dur="1">where were you</text><text start="11" dur="1">last night</text><text start="70" dur="1">out of range</text></transcript>');
  return new Response('', { status: 404 });
};
r = await clip({ videoId: 'abcdefghijk', start: 5, end: 60 });
eq('altyazı yedeği', [r.ok, r.captions, r.duration], [false, [{ t: 10, text: 'where were you last night' }], 754]);
eq('sebep', String(r.reason).includes('kapalı'), true);
eq('fmt parametresi silinir', calls.some((c) => c.includes('timedtext') && c.includes('fmt=')), false);

// 4) Model "izleyemiyorum" derse Lite denenmez
calls.length = 0;
handler = (url) => (url.includes('generativelanguage') ? gem({ ok: false, reason: 'Konuşma yok.' }) : new Response('{}', { status: 200 }));
r = await clip({ videoId: 'abcdefghijk', start: 0, end: 60 });
eq('ok=false → lite yok', [r.reason, calls.filter((c) => c.includes('lite:')).length], ['Konuşma yok.', 0]);

// Kota göstergesi için yedeğe geçiş etiketi
eq('fallbackTag', fallbackTag(['gemini-flash-latest: 429 {"error"}', 'groq: TypeError: fetch failed', 'gemini-lite: 503 x']), 'gemini-flash-latest:429,groq:err,gemini-lite:503');
console.log(fail ? `worker-clip: ${fail} hata` : 'worker-clip: ok');
if (fail) process.exit(1);
