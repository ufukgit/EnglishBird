// Teşhis: cihaz durumu, Worker testleri (bağlantı, anahtarlar, yapay zekâ, insan sesi, yedek) ve son hatalar.
// Amaç: bir şey bozulduğunda tek ekran görüntüsüyle sebebini görmek.
import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { fetchSpeech, listCloudBackups, workerFetch } from '../lib/api';
import { currentAsrEngine } from '../lib/asr';
import { getSettings, type Settings } from '../lib/db';
import { clearDiag, diagLog, type DiagEntry } from '../lib/diag';
import { asrLog } from '../lib/recorder';
import { humanVoiceEnabled } from '../lib/tts';
import { LIMITS, SERVICE_TR, trackChat, usageToday, type DayUsage, type Service } from '../lib/usage';

interface Check {
  name: string;
  ok: boolean | null; // null: sürüyor
  msg: string;
}

interface Health {
  keys: { groq: boolean; gemini: boolean; openrouter: boolean };
  models: Record<string, string>;
  tts: { usedToday: number; budget: number };
  push: boolean;
}

const AREA_TR: Record<string, string> = {
  ses: 'İnsan sesi',
  'yapay-zeka': 'Yapay zekâ',
  kesit: 'Kesit',
  'ses-tanima': 'Ses tanıma',
  yedek: 'Yedek',
  worker: 'Worker',
  bildirim: 'Bildirim',
};

const when = (iso: string) => new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function deviceInfo(s: Settings): Promise<[string, string][]> {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone ?? matchMedia('(display-mode: standalone)').matches;
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  let cached = 0;
  try {
    cached = (await (await caches.open('eb-tts-v1')).keys()).length;
  } catch {
    /* yok */
  }
  return [
    ['Sürüm', __BUILD__],
    ['Ana ekrandan açık', standalone ? 'evet' : 'hayır (Paylaş → Ana Ekrana Ekle)'],
    ['Kalıcı depolama', persisted ? 'evet' : 'hayır'],
    ['Yerel veri', est?.usage ? `${(est.usage / 1e6).toFixed(1)} MB` : '?'],
    ['Worker', s.workerUrl && s.secret ? s.workerUrl.replace(/^https?:\/\//, '') : 'ayarlı değil'],
    ['Ses tanıma', currentAsrEngine() === 'whisper' ? 'Whisper' : 'Safari'],
    ['Seslendirme', humanVoiceEnabled() ? 'insan sesi' : 'iPhone sesi'],
    ['Cihazda saklı ses', `${cached} cümle`],
  ];
}

export default function Diag({ onExit }: { onExit: () => void }) {
  const [info, setInfo] = useState<[string, string][]>([]);
  const [checks, setChecks] = useState<Check[]>([]);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<DiagEntry[]>([]);
  const [copied, setCopied] = useState(false);
  const [usage, setUsage] = useState<DayUsage>(usageToday());
  const [tts, setTts] = useState<Health['tts'] | null>(null);

  useEffect(() => {
    void getSettings().then(deviceInfo).then(setInfo);
    const asrErr: DiagEntry[] = asrLog()
      .filter((e) => e.error && e.error !== 'no-speech' && e.error !== 'too-short')
      .map((e) => ({ at: e.at, area: 'ses-tanima', msg: `${e.engine}: ${e.error}`, detail: e.bytes ? `${e.bytes} bayt, ${e.ms} ms` : undefined }));
    setLog([...diagLog(), ...asrErr].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40));
    // İnsan sesi kotası Worker'da sayılır: sessizce sor
    void getSettings().then(async (s) => {
      if (!s.workerUrl || !s.secret) return;
      const r = await workerFetch('/api/health').catch(() => null);
      if (r?.ok) setTts(((await r.json()) as Health).tts);
    });
  }, []);

  const run = async () => {
    setRunning(true);
    const out: Check[] = [];
    const push = (c: Check) => {
      out.push(c);
      setChecks([...out]);
    };
    const s = await getSettings();
    if (!s.workerUrl || !s.secret) {
      push({ name: 'Worker', ok: false, msg: 'Ayarlar → Worker: adres ve gizli anahtar gir.' });
      setRunning(false);
      return;
    }
    // 1) Bağlantı + anahtarlar
    let h: Health | null = null;
    try {
      const r = await workerFetch('/api/health');
      if (r?.status === 401) push({ name: 'Worker', ok: false, msg: 'Gizli anahtar yanlış.' });
      else if (r?.status === 404) push({ name: 'Worker', ok: false, msg: 'Worker eski sürümde (yayın bekleniyor olabilir).' });
      else if (!r?.ok) push({ name: 'Worker', ok: false, msg: `Hata ${r?.status}` });
      else {
        h = (await r.json()) as Health;
        push({ name: 'Worker', ok: true, msg: 'Bağlantı tamam.' });
        const missing = Object.entries(h.keys)
          .filter(([, v]) => !v)
          .map(([k]) => ({ groq: 'GROQ_API_KEY', gemini: 'GEMINI_API_KEY', openrouter: 'OPENROUTER_API_KEY' })[k]);
        push({
          name: 'Anahtarlar',
          ok: !h.keys.gemini || !h.keys.groq ? false : true,
          msg: missing.length ? `Eksik: ${missing.join(', ')} (Cloudflare → englishbird-api → Settings → Variables and Secrets)` : 'Groq, Gemini, OpenRouter kurulu.',
        });
        push({ name: 'İnsan sesi kotası', ok: h.tts.usedToday < h.tts.budget, msg: `Bugün ${h.tts.usedToday} / ${h.tts.budget} karakter (UTC gün).` });
      }
    } catch (e) {
      push({ name: 'Worker', ok: false, msg: `Ulaşılamadı: ${(e as Error).message}` });
    }
    if (!h) {
      setRunning(false);
      return;
    }
    // 2) Yapay zekâ (kısa istek)
    try {
      const t0 = performance.now();
      const r = await workerFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ purpose: 'content', json: true, max_tokens: 20, messages: [{ role: 'user', content: 'Return ONLY {"ok": true}' }] }),
      });
      const ms = Math.round(performance.now() - t0);
      if (r?.ok) trackChat(r.headers.get('x-provider'), 40, 20, r.headers.get('x-fallback'), r.headers.get('x-quota-left'));
      push(r?.ok ? { name: 'Yapay zekâ', ok: true, msg: `Cevap ${ms} ms · ${r.headers.get('x-provider') ?? '?'}` } : { name: 'Yapay zekâ', ok: false, msg: `Hata ${r?.status}: ${(await r?.text())?.slice(0, 160)}` });
    } catch (e) {
      push({ name: 'Yapay zekâ', ok: false, msg: (e as Error).message });
    }
    // 3) İnsan sesi
    const t0 = performance.now();
    const a = await fetchSpeech({ text: 'Test.', voice: 'asteria', lite: true, store: true });
    push(a ? { name: 'İnsan sesi', ok: true, msg: `${(a.blob.size / 1024).toFixed(0)} KB · ${a.source} · ${Math.round(performance.now() - t0)} ms` } : { name: 'İnsan sesi', ok: false, msg: 'Ses gelmedi (ayrıntı aşağıdaki kayıtta).' });
    // 4) Bulut yedeği
    try {
      const b = await listCloudBackups();
      push(b.length ? { name: 'Bulut yedeği', ok: true, msg: `${b.length} kopya · en son ${when(b[0].at)} (${b[0].items} öğe)` } : { name: 'Bulut yedeği', ok: false, msg: 'Henüz yedek yok: Ayarlar → Buluta yedekle.' });
    } catch (e) {
      push({ name: 'Bulut yedeği', ok: false, msg: (e as Error).message });
    }
    setRunning(false);
    setLog(diagLog());
    setUsage(usageToday());
    if (h) setTts(h.tts);
  };

  const copy = async () => {
    const text = [
      ...info.map(([k, v]) => `${k}: ${v}`),
      '',
      ...checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.name}: ${c.msg}`),
      '',
      `Kullanım ${usage.day}: ${JSON.stringify({ req: usage.req, tok: usage.tok, audioSec: usage.audioSec, limited: usage.limited, left: usage.left })}`,
      '',
      ...log.map((e) => `${when(e.at)} [${AREA_TR[e.area] ?? e.area}] ${e.msg}${e.detail ? ` — ${e.detail}` : ''}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      /* izin yok */
    }
  };

  return (
    <main className="session diag">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <span className="free-title">Teşhis</span>
      </div>
      <div className="step">
        <h2>Cihaz</h2>
        <dl className="diag-info">
          {info.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>

        <h2>Bugünkü kullanım</h2>
        <Quota usage={usage} tts={tts} />

        <h2>Testler</h2>
        <button className="primary" disabled={running} onClick={() => void run()}>
          {running ? 'Deneniyor…' : 'Testleri çalıştır'}
        </button>
        <ul className="diag-checks">
          {checks.map((c) => (
            <li key={c.name} className={c.ok ? 'ok' : 'bad'}>
              <b>
                {c.ok ? '✓' : '✗'} {c.name}
              </b>{' '}
              {c.msg}
            </li>
          ))}
        </ul>

        <h2>Son hatalar</h2>
        {!log.length && <p className="muted small">Kayıtlı hata yok.</p>}
        <ul className="diag-log">
          {log.map((e, i) => (
            <li key={i}>
              <span className="muted small">
                {when(e.at)} · {AREA_TR[e.area] ?? e.area}
              </span>
              <span>{e.msg}</span>
              {e.detail && <small className="muted">{e.detail}</small>}
            </li>
          ))}
        </ul>
        <div className="row">
          <button className="chip" onClick={() => void copy()}>
            {copied ? 'Kopyalandı ✓' : 'Hepsini kopyala'}
          </button>
          <button
            className="chip"
            onClick={() => {
              clearDiag();
              setLog([]);
            }}
          >
            Kayıtları temizle
          </button>
        </div>
        <p className="muted small">Bir şey çalışmazsa bu sayfanın ekran görüntüsünü at. Gizli anahtarın kendisi burada hiç gösterilmez.</p>
      </div>
    </main>
  );
}

const ORDER: Service[] = ['groq', 'gemini', 'gemini-lite', 'whisper', 'openrouter', 'workers-ai', 'whisper-cf'];
const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)} bin` : String(n));
const hm = (iso: string) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const p = Math.min(1, used / limit);
  const level = p >= 0.9 ? 'bad' : p >= 0.7 ? 'warn' : 'ok';
  return (
    <div className="qm">
      <div className="qm-head">
        <span>{label}</span>
        <span className={`qm-pct ${level}`}>
          {level === 'bad' ? '⚠ ' : ''}%{Math.round(p * 100)}
        </span>
      </div>
      <div className="qm-track" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`qm-fill ${level}`} style={{ width: `${Math.max(2, p * 100)}%` }} />
      </div>
    </div>
  );
}

/** Ücretsiz servislerin bugünkü kullanımı (cihazda sayılır; insan sesi Worker'dan) */
function Quota({ usage: u, tts }: { usage: DayUsage; tts: { usedToday: number; budget: number } | null }) {
  const rows = ORDER.filter((s) => u.req[s] || u.limited[s] || s === 'groq' || s === 'gemini');
  return (
    <div className="card quota">
      {rows.map((s) => {
        const lim = LIMITS[s];
        const req = u.req[s] ?? 0;
        return (
          <div key={s} className="quota-row">
            <b>{SERVICE_TR[s]}</b>
            <span className="muted small">
              {req} istek{u.tok[s] ? ` · ≈${k(u.tok[s]!)} token` : ''}
              {s === 'whisper' && u.audioSec ? ` · ${Math.round(u.audioSec / 60)} dk ses` : ''}
              {u.left[s] != null ? ` · Groq'a göre kalan ${u.left[s]} istek` : ''}
            </span>
            {lim?.tok && <Meter label={`Token (günlük ${k(lim.tok)})`} used={u.tok[s] ?? 0} limit={lim.tok} />}
            {lim?.req && !lim.tok && <Meter label={`İstek (günlük ${k(lim.req)})`} used={req} limit={lim.req} />}
            {lim?.audioSec && <Meter label={`Ses (günlük ${Math.round(lim.audioSec / 60)} dk)`} used={u.audioSec} limit={lim.audioSec} />}
            {(s === 'gemini' || s === 'gemini-lite') && !u.limited[s] && <span className="muted small">Günlük sınır hesabına göre değişir (AI Studio → Rate limits).</span>}
            {u.limited[s] && <span className="quota-hit">⚠ Kota doldu ({hm(u.limited[s]!)}): yedek servise geçildi.</span>}
          </div>
        );
      })}
      {tts && (
        <div className="quota-row">
          <b>İnsan sesi (Cloudflare)</b>
          <span className="muted small">
            {k(tts.usedToday)} / {k(tts.budget)} karakter · dolunca iPhone sesine geçer
          </span>
          <Meter label="Karakter" used={tts.usedToday} limit={tts.budget} />
        </div>
      )}
      <p className="muted small">Bu cihazdan bugün (UTC) yapılan istekler; sayılar yaklaşık. Bir servis dolunca uygulama sıradaki ücretsiz servise geçer.</p>
    </div>
  );
}
