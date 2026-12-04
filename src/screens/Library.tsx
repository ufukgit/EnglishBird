import { currentStep, logLevels, stepLabel } from '../lib/placement';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DOMAIN_TR, getPattern, getWord, PATTERNS, WORDS } from '../lib/content';
import { allItems, deleteItem, exportAll, getSettings, importAll, setMeta, type ItemState, type Settings } from '../lib/db';
import { backupToCloud, enableReminders, listCloudBackups, restoreFromCloud, testReminder, testWorker, type CloudBackup } from '../lib/api';
import { setSfxEnabled } from '../lib/sfx';
import { setAsrEngine } from '../lib/asr';
import { asrLog, setLivePreview } from '../lib/recorder';
import { setPronunciationCheck } from '../lib/pronounce';
import { speak, type Accent } from '../lib/voice';
import { setHumanVoice } from '../lib/tts';
import { RUNG_NAMES } from '../lib/types';
import { CUSTOM_MAX } from '../lib/srs';

export default function Library() {
  const [states, setStates] = useState<Map<string, ItemState>>(new Map());
  const [tab, setTab] = useState<'word' | 'pattern' | 'settings'>('word');
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    void (async () => {
      setStates(new Map((await allItems()).map((i) => [i.id, i])));
      setSettings(await getSettings());
    })();
  }, []);

  return (
    <main>
      <h1>Kütüphane</h1>
      <div className="segmented">
        {(['word', 'pattern', 'settings'] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {{ word: 'Kelimeler', pattern: 'Kalıplar', settings: 'Ayarlar' }[t]}
          </button>
        ))}
      </div>
      {tab === 'word' && <MyWords states={states} onDelete={(id) => setStates((m) => new Map([...m].filter(([k]) => k !== id)))} />}
      {tab !== 'settings' && <ItemList key={tab} type={tab} states={states} accent={settings?.accent ?? 'en-US'} />}
      {tab === 'settings' && settings && <SettingsPanel initial={settings} />}
    </main>
  );
}


/** Kesit ve sohbetlerden "+ Tekrara" ile eklenen kelime kartları */
function MyWords({ states, onDelete }: { states: Map<string, ItemState>; onDelete: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const mine = [...states.values()].filter((i) => i.error?.kind === 'vocab').sort((a, b) => b.introducedOn.localeCompare(a.introducedOn));
  if (!mine.length) return null;
  return (
    <div className="card my-words">
      <button className="link" onClick={() => setOpen(!open)}>
        <b>Kendi kelimelerim ({mine.length})</b> {open ? '▲' : '▼'}
      </button>
      {open &&
        mine.map((i) => (
          <div key={i.id} className="vocab-row">
            <span>
              <b>{i.error!.better}</b> <span className="muted">{i.error!.quote}</span>
            </span>
            <button
              className="link"
              aria-label="Sil"
              onClick={async () => {
                if (!confirm(`"${i.error!.better}" tekrardan çıkarılsın mı?`)) return;
                await deleteItem(i.id);
                onDelete(i.id);
              }}
            >
              ✕
            </button>
          </div>
        ))}
    </div>
  );
}

type Filter = 'all' | 'learned' | 'new';

function ItemList({ states, accent, type }: { states: Map<string, ItemState>; accent: Accent; type: 'word' | 'pattern' }) {
  const [open, setOpen] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const max = CUSTOM_MAX[type];
  const noun = type === 'word' ? 'kelime' : 'kalıp';

  // Bütün içerik (996 kelime / 150 kalıp), öğrenme durumuyla birlikte
  const rows = useMemo(() => {
    const base =
      type === 'word'
        ? WORDS.map((w) => ({ id: w.id, text: w.text, sub: w.tr, group: DOMAIN_TR[w.domains[0]] ?? '' }))
        : PATTERNS.map((p) => ({ id: p.id, text: p.text, sub: `${p.tr} · ${p.function}`, group: p.cefr }));
    return base.map((r) => ({ ...r, st: states.get(r.id) }));
  }, [type, states]);
  const isLearned = (r: (typeof rows)[number]) => !!r.st && (!!r.st.card || r.st.attempts.length > 0);
  const counts = { all: rows.length, learned: rows.filter(isLearned).length, new: rows.filter((r) => !isLearned(r)).length };
  const needle = q.trim().toLowerCase();
  const shown = rows
    .filter((r) => (filter === 'all' ? true : filter === 'learned' ? isLearned(r) : !isLearned(r)))
    .filter((r) => !needle || r.text.toLowerCase().includes(needle) || r.sub.toLowerCase().includes(needle))
    .sort((a, b) => (filter === 'learned' ? (b.st?.lastSeen ?? '').localeCompare(a.st?.lastSeen ?? '') : 0));

  const toggle = (id: string) =>
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= max ? s : [...s, id]));

  const startReview = async () => {
    await setMeta('customReview', { type, ids: sel });
    location.hash = type === 'word' ? '#/session/review/custom' : '#/session/patterns/custom';
  };

  return (
    <>
      <div className="segmented small-seg">
        {(['all', 'learned', 'new'] as const).map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {{ all: 'Tümü', learned: 'Öğrendiğim', new: 'Yeni' }[f]} <span className="muted">{counts[f]}</span>
          </button>
        ))}
      </div>
      <input className="search" type="search" placeholder={type === 'word' ? 'Kelime ya da Türkçe anlam ara' : 'Kalıp ya da işlev ara'} value={q} onChange={(e) => setQ(e.target.value)} />

      <div className="row between select-bar">
        {selecting ? (
          <>
            <span className="muted small">
              {sel.length}/{max} {noun} seçildi
            </span>
            <span className="row">
              {sel.length > 0 && (
                <button className="chip" onClick={() => setSel([])}>
                  Temizle
                </button>
              )}
              <button
                className="chip"
                onClick={() => {
                  setSelecting(false);
                  setSel([]);
                }}
              >
                Vazgeç
              </button>
            </span>
          </>
        ) : (
          <button className="chip" onClick={() => setSelecting(true)}>
            ☑︎ Seç ve tekrar et
          </button>
        )}
      </div>
      {shown.length === 0 && <p className="muted">Sonuç yok.</p>}
      <div className="list">
        {shown.map((r, i) => {
          const it = r.st;
          const learned = isLearned(r);
          const w = getWord(r.id);
          const p = getPattern(r.id);
          const due = it?.card ? new Date(it.card.due) : null;
          const checked = sel.includes(r.id);
          const header = filter !== 'learned' && !needle && type === 'word' && (i === 0 || shown[i - 1].group !== r.group);
          return (
            <div key={r.id}>
              {header && <p className="group-head">{r.group}</p>}
              <div
                className={`list-item${selecting ? ' selectable' : ''}${checked ? ' checked' : ''}${learned ? '' : ' unlearned'}`}
                onClick={() => (selecting ? toggle(r.id) : setOpen(open === r.id ? null : r.id))}
              >
                <div className="row between" style={{ flexWrap: 'nowrap' }}>
                  <span className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
                    {selecting && <span className={`check${checked ? ' on' : ''}`}>{checked ? '✓' : ''}</span>}
                    <span className="item-texts">
                      <span className="big-ish">{r.text}</span>
                      <span className="muted small">{r.sub}</span>
                    </span>
                  </span>
                  {learned && it ? (
                    <span className="dots" title={RUNG_NAMES[it.rung]}>
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <i key={n} className={n <= it.rung ? 'on' : ''} />
                      ))}
                    </span>
                  ) : (
                    <span className="new-tag">yeni</span>
                  )}
                </div>
                {!selecting && open === r.id && (
                  <div className="detail">
                    {it && learned && (
                      <p className="muted">
                        <b>{RUNG_NAMES[it.rung]}</b>
                      </p>
                    )}
                    {(w?.examples ?? p?.variations ?? []).map((e) => (
                      <p key={e}>
                        <button
                          className="link"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void speak(e.replace(/…/g, ''), { accent });
                          }}
                        >
                          🔊
                        </button>{' '}
                        {e}
                      </p>
                    ))}
                    {due && <p className="muted small">Sonraki tekrar: {due.toLocaleDateString('tr-TR')}</p>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {selecting && <div style={{ height: 84 }} />}
      {selecting && sel.length > 0 && (
        <div className="select-go">
          <button className="primary go" onClick={() => void startReview()}>
            Seçilen {sel.length} {type === 'word' ? 'kelimeyi' : 'kalıbı'} tekrar et
          </button>
        </div>
      )}
    </>
  );
}

function AsrLogView() {
  const [open, setOpen] = useState(false);
  const log = open ? asrLog() : [];
  return (
    <div>
      <button onClick={() => setOpen(!open)}>{open ? 'Gizle' : 'Son denemeleri göster'}</button>
      {open && (
        <pre>
          {log.length === 0
            ? 'Kayıt yok.'
            : log
                .map(
                  (e) =>
                    `${new Date(e.at).toLocaleTimeString('tr-TR')} ${e.engine} ${(e.ms / 1000).toFixed(1)}sn` +
                    (e.bytes !== undefined ? ` ${Math.round(e.bytes / 1024)}KB` : '') +
                    (e.fresh !== undefined ? (e.fresh ? ' yeni-mik' : ' aynı-mik') : '') +
                    (e.track ? ` ${e.track}` : '') +
                    (e.noSpeech !== undefined ? ` sessizlik:${e.noSpeech.toFixed(2)}` : '') +
                    `\n   → ${e.text ? `"${e.text}"` : '—'}${e.error ? ` (${e.error})` : ''}`,
                )
                .join('\n')}
        </pre>
      )}
    </div>
  );
}

function SettingsPanel({ initial }: { initial: Settings }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState('');
  const [backups, setBackups] = useState<CloudBackup[] | null>(null);
  const [remMsg, setRemMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const save = async (next: Settings) => {
    setS(next);
    await setMeta('settings', next);
    void logLevels();
    setAsrEngine(next.asr === 'whisper' && next.workerUrl && next.secret ? 'whisper' : 'safari');
    setHumanVoice(next.voice !== 'device' && !!next.workerUrl && !!next.secret);
  };

  const download = async () => {
    const data = JSON.stringify(await exportAll());
    const name = `englishbird-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([data], name, { type: 'application/json' });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name }).catch(() => undefined);
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
    }
  };

  const upload = async (f: File) => {
    try {
      await importAll(JSON.parse(await f.text()));
      setMsg('Yedek yüklendi. Uygulama yenileniyor…');
      setTimeout(() => location.reload(), 800);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div>
      <h2>Seviye</h2>
      <div className="segmented">
        {(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((l) => (
          <button key={l} aria-pressed={s.level === l} onClick={() => save({ ...s, level: l, speakStep: 2 })}>
            {l}
          </button>
        ))}
      </div>
      <p className="muted small">Konuşma seviyen ({stepLabel(currentStep(s, 'speak'))}). Seviye testi ve günlük başarın bunu ayarlar; istersen elle değiştir.</p>

      <h2>Hatırlatma</h2>
      <div className="row">
        <button onClick={async () => setRemMsg(await enableReminders())}>Hatırlatmaları aç</button>
        <button
          onClick={async () => {
            setRemMsg('10 saniye içinde uygulamayı kapat (ana ekrana dön)…');
            setRemMsg(await testReminder(10));
          }}
        >
          Test bildirimi
        </button>
      </div>
      {remMsg && <p className="card small">{remMsg}</p>}

      <h2>Ses efektleri</h2>
      <div className="segmented">
        <button aria-pressed={s.sfx} onClick={() => { setSfxEnabled(true); void save({ ...s, sfx: true }); }}>Açık</button>
        <button aria-pressed={!s.sfx} onClick={() => { setSfxEnabled(false); void save({ ...s, sfx: false }); }}>Kapalı</button>
      </div>

      <h2>Ses tanıma</h2>
      <div className="segmented">
        <button aria-pressed={s.asr === 'whisper'} onClick={() => { setAsrEngine(s.workerUrl && s.secret ? 'whisper' : 'safari'); void save({ ...s, asr: 'whisper' }); }}>
          Whisper (önerilen)
        </button>
        <button aria-pressed={s.asr === 'safari'} onClick={() => { setAsrEngine('safari'); void save({ ...s, asr: 'safari' }); }}>
          Safari
        </button>
      </div>
      <p className="muted small">Whisper daha güvenilir; Worker bağlantısı gerekir. Safari anlık yazı gösterir ama iOS'ta takılabilir.</p>
      <div className="segmented">
        <button aria-pressed={s.live} onClick={() => { setLivePreview(true); void save({ ...s, live: true }); }}>
          Canlı yazı açık
        </button>
        <button aria-pressed={!s.live} onClick={() => { setLivePreview(false); void save({ ...s, live: false }); }}>
          Kapalı
        </button>
      </div>
      <p className="muted small">Whisper'da konuşurken söylediğin ~2 sn arayla görünür. Kapatırsan yazı yalnızca bırakınca gelir (daha az istek).</p>

      <h2>Telaffuz kontrolü</h2>
      <div className="segmented">
        <button aria-pressed={s.pron} onClick={() => { setPronunciationCheck(true); void save({ ...s, pron: true }); }}>
          Açık
        </button>
        <button aria-pressed={!s.pron} onClick={() => { setPronunciationCheck(false); void save({ ...s, pron: false }); }}>
          Kapalı
        </button>
      </div>
      <p className="muted small">Kaydın sesi dinlenir; yanlış söylediğin kelimeler doğrusuyla gösterilir. Whisper ve Worker gerekir.</p>

      <h2>Mikrofon</h2>
      <div className="segmented">
        <button aria-pressed={s.micMode === 'hold'} onClick={() => save({ ...s, micMode: 'hold' })}>
          Basılı tut
        </button>
        <button aria-pressed={s.micMode === 'tap'} onClick={() => save({ ...s, micMode: 'tap' })}>
          Dokun başlat/bitir
        </button>
      </div>

      <p className="muted small">
        Mikrofon izni her seferinde soruluyorsa: iPhone Ayarlar → Uygulamalar → Safari → Mikrofon → İzin Ver.
      </p>

      <h2>Ana ses</h2>
      <div className="segmented">
        {(['en-US', 'en-GB', 'en-AU', 'en-IN'] as Accent[]).map((a) => (
          <button key={a} aria-pressed={s.accent === a} onClick={() => save({ ...s, accent: a })}>
            {{ 'en-US': 'ABD', 'en-GB': 'İngiliz', 'en-AU': 'Avustralya', 'en-IN': 'Hint' }[a]}
          </button>
        ))}
      </div>
      <p className="muted small">Ses gelmezse sessiz modu kapat.</p>

      <h2>Seslendirme</h2>
      <div className="segmented">
        <button aria-pressed={s.voice !== 'device'} onClick={() => void save({ ...s, voice: 'human' })}>
          İnsan sesi (önerilen)
        </button>
        <button aria-pressed={s.voice === 'device'} onClick={() => void save({ ...s, voice: 'device' })}>
          iPhone sesi
        </button>
      </div>
      <div className="row">
        <button className="chip" onClick={() => void speak("Hi! This is how I sound. Let's practise together.", { accent: s.accent })}>▶ Sesi dene</button>
      </div>
      <p className="muted small">
        İnsan sesi Worker'da yapay zekâyla üretilir (ABD ve İngiliz aksanı); her cümle bir kez indirilir, sonra internetsiz çalar.
        Günlük ücretsiz kota dolarsa ya da internet yoksa iPhone sesine geçer. Avustralya ve Hint aksanının insan sesi yok:
        iPhone'da o aksanın Premium/Gelişmiş sesi yüklüyse aksan korunur, yoksa İngiliz/ABD insan sesiyle çalar. Sesleri indirmek
        için: iPhone Ayarlar → Erişilebilirlik → Seslendirilen İçerik → Sesler → İngilizce.
      </p>

      <h2>Yedek</h2>
      <div className="row">
        <button onClick={() => void download()}>Yedeği indir</button>
        <button onClick={() => fileRef.current?.click()}>Yedeği yükle</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      </div>
      <p className="muted small">
        Her ders ve etkinlik bitince veriler otomatik buluta (Worker) yedeklenir; son 40 günün her günü için ayrı kopya
        tutulur. Uygulamayı ana ekrandan silersen telefondaki veriler ve Worker ayarları da gider: Worker adresini ve
        gizli anahtarı güvenli bir yerde (ör. parola uygulaması) sakla; geri yüklemek için önce onları girmen gerekir.
      </p>

      <h2>Worker</h2>
      <label className="field">
        <span>Adres</span>
        <input value={s.workerUrl} placeholder="https://englishbird-api.….workers.dev" onChange={(e) => void save({ ...s, workerUrl: e.target.value.trim() })} />
      </label>
      <label className="field">
        <span>Gizli anahtar</span>
        <input type="password" value={s.secret} onChange={(e) => void save({ ...s, secret: e.target.value.trim() })} />
      </label>
      <div className="row">
        <button onClick={async () => setMsg(await testWorker())}>Bağlantıyı dene</button>
        <button onClick={async () => setMsg((await backupToCloud()) ? 'Buluta yedeklendi.' : 'Yedeklenemedi.')}>Buluta yedekle</button>
        <button
          onClick={async () => {
            try {
              setBackups(await listCloudBackups());
            } catch (e) {
              setMsg((e as Error).message);
            }
          }}
        >
          Buluttan geri yükle
        </button>
      </div>
      {msg && <p className="card">{msg}</p>}
      {backups && (
        <div className="card backup-list">
          <p className="small">
            Hangi yedeğe dönülsün? Şu anki verilerin <b>yerini alır</b> (önce "Yedeği indir" ile dosya almak iyi olur).
          </p>
          {backups.length === 0 && <p className="muted small">Bulutta yedek yok.</p>}
          {backups.map((b) => (
            <button
              key={b.key}
              className="chip"
              onClick={async () => {
                if (!confirm(`${backupLabel(b)} yedeğine dönülsün mü? Şu anki veriler silinir.`)) return;
                try {
                  await importAll(await restoreFromCloud(b.key));
                  setMsg('Buluttan geri yüklendi. Yenileniyor…');
                  setTimeout(() => location.reload(), 800);
                } catch (e) {
                  setMsg((e as Error).message);
                }
              }}
            >
              {backupLabel(b)}
            </button>
          ))}
          <button className="link" onClick={() => setBackups(null)}>
            Vazgeç
          </button>
        </div>
      )}

      <h2>Ses tanıma kaydı</h2>
      <AsrLogView />

      <h2>Diğer</h2>
      <div className="row">
        <button onClick={() => (location.hash = '#/diag')}>🩺 Teşhis</button>
        <button onClick={() => (location.hash = '#/test')}>iPhone ses testi</button>
      </div>
      <p className="muted small">Bir şey çalışmazsa Teşhis'te "Testleri çalıştır"a bas ve ekran görüntüsünü at.</p>
      <p className="muted small">Sürüm {__BUILD__}</p>
    </div>
  );
}

function backupLabel(b: CloudBackup) {
  const d = new Date(b.at);
  const when = d.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const tag = b.key === 'backup' ? 'en son' : b.key === 'backup-prev' ? 'bir önceki' : b.key.startsWith('backup:keep:') ? 'küçülmeden önce saklanan' : 'günlük';
  return `${when} · ${b.items} öğe · ${tag}`;
}
