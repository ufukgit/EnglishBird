// Worker yedeği: günlük kopya, bir önceki kopya, veri birden küçülünce eskisinin saklanması, liste.
import worker from '../worker/src/index';

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail++;
    console.error(`✗ ${name}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
  }
};

const kv = new Map<string, { value: string; metadata?: unknown }>();
const STORE = {
  get: async (k: string) => kv.get(k)?.value ?? null,
  put: async (k: string, value: string, o?: { metadata?: unknown }) => void kv.set(k, { value, metadata: o?.metadata }),
  getWithMetadata: async (k: string, type?: string) => {
    const e = kv.get(k);
    if (!e) return { value: null, metadata: null };
    return { value: type === 'stream' ? new Response(e.value).body : e.value, metadata: e.metadata ?? null };
  },
  list: async ({ prefix }: { prefix: string }) => ({
    keys: [...kv.entries()].filter(([k]) => k.startsWith(prefix)).map(([name, e]) => ({ name, metadata: e.metadata })),
    list_complete: true,
  }),
};
const env = { STORE, APP_SECRET: 's', APP_ORIGIN: 'https://app' } as never;
const call = (path: string, init: RequestInit = {}) =>
  worker.fetch(new Request('https://w' + path, { ...init, headers: { authorization: 'Bearer s' } }), env, {} as never);
const data = (n: number) => JSON.stringify({ app: 'englishbird', items: Array.from({ length: n }, (_, i) => ({ id: i })), sessions: [], meta: {} });

eq('ilk yedek', await (await call('/api/backup', { method: 'PUT', body: data(100) })).json(), { ok: true, bytes: data(100).length, items: 100, kept: false });
await call('/api/backup', { method: 'PUT', body: data(110) });
eq('bir önceki', JSON.parse(kv.get('backup-prev')!.value).items.length, 100);
const day = new Date().toISOString().slice(0, 10);
eq('günlük kopya', JSON.parse(kv.get(`backup:${day}`)!.value).items.length, 110);
// Veriler silinmiş: 3 öğelik yedek iki kez gelir → 110'luk kopya ayrıca saklanır
const r = (await (await call('/api/backup', { method: 'PUT', body: data(3) })).json()) as { kept: boolean };
await call('/api/backup', { method: 'PUT', body: data(4) });
eq('küçülmede saklandı', r.kept, true);
const keep = [...kv.keys()].filter((k) => k.startsWith('backup:keep:'));
eq('saklanan kopya 110 öğe', keep.map((k) => JSON.parse(kv.get(k)!.value).items.length), [110]);
const list = (await (await call('/api/backups')).json()) as { key: string; items: number }[];
eq('liste', list.map((b) => `${b.key.replace(/:\d.*$/, '')}=${b.items}`).sort(), ['backup-prev=3', 'backup:keep=110', 'backup=4', 'backup=4'].sort());
const old = await (await call('/api/backup?key=' + encodeURIComponent(keep[0]))).json();
eq('seçilen kopya alınır', (old as { items: unknown[] }).items.length, 110);
eq('geçersiz anahtar → ana yedek', ((await (await call('/api/backup?key=push-sub')).json()) as { items: unknown[] }).items.length, 4);

console.log(fail ? `worker-backup: ${fail} hata` : 'worker-backup: ok');
if (fail) process.exit(1);
