// Worker /api/tts: önbellek, günlük bütçe ve MeloTTS'e düşme (Workers AI ve KV taklit edilir).
import worker from '../worker/src/index';

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail++;
    console.error(`✗ ${name}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
  }
};

const kv = new Map<string, string | ArrayBuffer>();
const STORE = {
  get: async (k: string, type?: string) => {
    const v = kv.get(k);
    if (v === undefined) return null;
    return type === 'arrayBuffer' ? v : v;
  },
  put: async (k: string, v: string | ArrayBuffer) => void kv.set(k, v),
};
const calls: string[] = [];
let auraFails = false;
const AI = {
  run: async (model: string, input: { text?: string; prompt?: string; speaker?: string }) => {
    calls.push(model);
    if (model.includes('aura')) {
      if (auraFails) throw new Error('4006: daily free allocation used');
      return new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array(500).fill(7)), c.close()) });
    }
    return { audio: btoa('x'.repeat(400)) };
  },
};
const env = { STORE, AI, APP_SECRET: 's', APP_ORIGIN: 'https://app', TTS_DAILY_CHARS: '40' } as never;
const post = (body: object) =>
  worker.fetch(new Request('https://w/api/tts', { method: 'POST', headers: { authorization: 'Bearer s', origin: 'https://app' }, body: JSON.stringify(body) }), env, {} as never);

const r1 = await post({ text: 'Hello there, nice to meet you.', voice: 'orion' });
eq('aura ok', [r1.status, r1.headers.get('x-tts-source'), (await r1.arrayBuffer()).byteLength], [200, 'aura', 500]);
eq('cors expose', r1.headers.get('access-control-expose-headers')?.includes('x-tts-source'), true);
const r2 = await post({ text: 'Hello  there, nice to meet you. ', voice: 'orion' });
eq('cache hit (boşluk normalleşir)', [r2.headers.get('x-tts-source'), calls.length], ['cache', 1]);
const r3 = await post({ text: 'A second sentence that is long.', voice: 'orion' });
eq('bütçe doldu, lite yok → 503', r3.status, 503);
const r4 = await post({ text: 'A second sentence that is long.', voice: 'orion', lite: true });
eq('bütçe doldu, lite → melo', [r4.status, r4.headers.get('x-tts-source')], [200, 'melo']);
kv.clear();
auraFails = true;
const r5 = await post({ text: 'Short one.', voice: 'nobody', lite: true });
eq('aura hata → melo', r5.headers.get('x-tts-source'), 'melo');
const r6 = await post({ text: '   ' });
eq('boş metin', r6.status, 400);
auraFails = false;
await post({ text: 'Do not keep me.', store: false });
eq('store:false saklanmaz', [...kv.keys()].filter((k) => k.startsWith('tts:')).length, 0);
const r7 = await worker.fetch(new Request('https://w/api/tts', { method: 'POST', body: '{}' }), env, {} as never);
eq('yetkisiz', r7.status, 401);

console.log(fail ? `worker-tts: ${fail} hata` : 'worker-tts: ok');
if (fail) process.exit(1);
