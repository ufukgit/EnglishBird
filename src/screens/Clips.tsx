// Dizi/film kesitleri: kütüphane, kesit ekleme (YouTube bağlantısı + aralık) ve alıştırma
// (altyazısız izle → Türkçe sorular → dikte → transkript + kelimeler).
import AddWord from '../components/AddWord';
import { useEffect, useMemo, useRef, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import Retell from '../components/Retell';
import YouTube, { type YouTubeHandle } from '../components/YouTube';
import { backupToCloud, workerConfigured } from '../lib/api';
import {
  afterPractice,
  clipAsItem,
  deleteClip,
  fmtTime,
  isDue,
  lineRange,
  listClips,
  MAX_RANGE,
  parseTime,
  parseYouTube,
  prepareFromTranscript,
  prepareFromVideo,
  saveClip,
  searchUrl,
  sortClips,
  suggestScenes,
  type Clip,
  type PrepareError,
  type Prepared,
  type Scene,
} from '../lib/clips';
import { getSettings, putSession, type Settings } from '../lib/db';
import { sessionDay, shuffle } from '../lib/day';
import { dictationDiff, listenLevel, REASON_TR, reasonFor, saveListen, type DictWord, type ListenRecord, type MissReason } from '../lib/listening';
import { listenScore } from '../lib/placement';
import { sfx } from '../lib/sfx';
import { speak } from '../lib/voice';
import { getFocus } from '../lib/weakness';
import { DOMAIN_TR } from '../lib/content';
import type { Cefr } from '../lib/types';
import { Coach, Continue } from './steps';

// ---------------------------------------------------------------------------
// Alıştırma

interface QState {
  order: number[];
  picked: number[];
  done: boolean;
  firstOk: boolean;
}

function ClipPractice({ clip, settings, onDone }: { clip: Clip; settings: Settings; onDone: (r: ListenRecord | null) => void }) {
  const [phase, setPhase] = useState<'intro' | 'questions' | 'dictation' | 'transcript'>('intro');
  const yt = useRef<YouTubeHandle>(null);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(clip.start);
  const [slow, setSlow] = useState(false);
  const [cover, setCover] = useState(true);
  const [watches, setWatches] = useState(0);
  const [qs, setQs] = useState<QState[]>(() => clip.questions.map((q) => ({ order: shuffle(q.options.map((_, i) => i)), picked: [], done: false, firstOk: false })));
  const [unlocked, setUnlocked] = useState(true);
  const [typed, setTyped] = useState('');
  const [diff, setDiff] = useState<DictWord[] | null>(null);
  const [retell, setRetell] = useState(false);
  const rate = slow ? 0.75 : 1;
  const item = useMemo(() => clipAsItem(clip, settings.accent), [clip, settings.accent]);
  const level = listenLevel(settings) as Cefr;
  const dictLine = clip.lines[clip.dictation];
  const activeLine = clip.lines.findIndex((l, i) => l.t !== null && now >= l.t && now < (lineRange(clip, i)[1] ?? clip.end));

  const watch = async () => {
    setWatches((n) => n + 1);
    setUnlocked(true);
    await yt.current?.playRange(clip.start, clip.end, rate);
    if (phase === 'intro') setPhase('questions');
  };
  const replay5 = () => void yt.current?.playRange(Math.max(clip.start, now - 5), Math.min(clip.end, Math.max(now, clip.start + 5)), rate);
  const playLine = (i: number, r = rate) => {
    const [a, b] = lineRange(clip, i);
    void yt.current?.playRange(a, b, r);
  };
  const stop = () => yt.current?.stop();

  const answer = (qi: number, opt: number) => {
    setQs((all) =>
      all.map((q, i) => {
        if (i !== qi || q.done || q.picked.includes(opt)) return q;
        const picked = [...q.picked, opt];
        const ok = opt === 0;
        if (ok) sfx.correct();
        else sfx.wrong();
        return { ...q, picked, done: ok || picked.length >= 2, firstOk: ok && picked.length === 1 };
      }),
    );
    if (opt !== 0) setUnlocked(false);
  };
  const allDone = qs.every((q) => q.done);
  const hasLocked = qs.some((q) => !q.done && q.picked.length > 0);

  const check = (giveUp = false) => {
    stop();
    const d = dictationDiff(giveUp ? '' : typed, dictLine.text);
    setDiff(d);
    const miss = d.filter((w) => !w.ok).length;
    if (miss === 0) sfx.correct();
    else if (miss > d.length / 2) sfx.wrong();
  };

  const reasons = useMemo(() => {
    if (!diff) return null;
    const out: Partial<Record<MissReason, string[]>> = {};
    for (const w of diff.filter((x) => !x.ok)) {
      // Gerçek konuşma doğal hızda: açıklanamayan kaçırmalar "hız" sayılır.
      const r = reasonFor(w.word, item, settings.accent, { level, rate: 1.1, userAccent: settings.accent });
      (out[r] ??= []).push(w.word.replace(/[.,!?;:"]+$/g, ''));
    }
    return out;
  }, [diff, item, level, settings.accent]);

  const finish = () => {
    stop();
    const missed = diff?.filter((w) => !w.ok).map((w) => w.word) ?? [];
    onDone({
      id: item.id,
      day: sessionDay(),
      at: new Date().toISOString(),
      cefr: clip.cefr,
      domain: clip.domain,
      rate,
      listens: watches,
      qFirst: qs.filter((q) => q.firstOk).length,
      qTotal: qs.length,
      dictWords: diff?.length ?? 0,
      dictMissed: missed.length,
      reasons: Object.fromEntries(Object.entries(reasons ?? {}).map(([k, v]) => [k, v!.length])),
      missed,
      src: 'clip',
    });
  };

  const player = (
    <YouTube ref={yt} videoId={clip.videoId} start={clip.start} end={clip.end} hideSubs={cover && phase !== 'transcript'} onPlaying={setPlaying} onTime={setNow} />
  );
  const controls = (
    <div className="row center rate-row">
      <button className="chip" aria-pressed={slow} onClick={() => setSlow((x) => !x)}>
        0.75×
      </button>
      <button className="chip" disabled={!watches} onClick={replay5}>
        ↺ 5 sn
      </button>
      <button className="chip" aria-pressed={cover} onClick={() => setCover((x) => !x)}>
        Altyazı bandı
      </button>
      {playing && (
        <button className="chip" onClick={stop}>
          Durdur
        </button>
      )}
    </div>
  );

  if (phase === 'intro')
    return (
      <div className="step">
        <Coach mood={playing ? 'listen' : 'idle'} say={playing ? 'İzle, dinle…' : 'Altyazı yok. İzle!'} />
        {player}
        <div className="card listen-card">
          <p className="listen-title">{clip.title}</p>
          <p className="muted">
            <Icon name="flag" size={18} /> {clip.task}
          </p>
        </div>
        {controls}
        <div className="listen-row">
          <button className={`round big-play${playing ? ' pulse' : ''}`} aria-label="İzle" disabled={playing} onClick={() => void watch()}>
            <Icon name={playing ? 'ear' : 'play'} size={46} />
          </button>
        </div>
        <button className="link" onClick={() => setPhase('questions')}>
          İzledim, sorulara geç ›
        </button>
      </div>
    );

  if (phase === 'questions')
    return (
      <div className="step">
        <Coach mood={allDone ? 'happy' : hasLocked && !unlocked ? 'think' : 'listen'} say={allDone ? 'Şimdi dikte!' : hasLocked && !unlocked ? 'Bir daha izle!' : 'Cevapla'} />
        {player}
        {controls}
        {qs.map((q, qi) => {
          const src = clip.questions[qi];
          return (
            <div key={qi} className="card q-card">
              <p className="q-text">{src.q}</p>
              <div className="options">
                {q.order.map((o) => {
                  const cls = q.picked.includes(o) ? (o === 0 ? 'opt right' : 'opt wrong') : q.done && o === 0 ? 'opt right' : 'opt';
                  return (
                    <button key={o} className={cls} disabled={q.done || q.picked.includes(o) || (!unlocked && q.picked.length > 0)} onClick={() => answer(qi, o)}>
                      {src.options[o]}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div className="row center">
          <button className="secondary" disabled={playing} onClick={() => void watch()}>
            <Icon name="play" size={20} /> Bir daha izle
          </button>
        </div>
        {allDone && <Continue good={qs.every((q) => q.firstOk)} onClick={() => setPhase('dictation')} />}
      </div>
    );

  if (phase === 'dictation')
    return (
      <div className="step">
        <Coach mood={!diff ? 'listen' : diff.every((w) => w.ok) ? 'happy' : 'think'} say={!diff ? 'Bu satırı yaz!' : diff.every((w) => w.ok) ? 'Tamamını yakaladın!' : 'Kaçanlar kırmızı'} />
        {player}
        <div className="listen-row">
          <button className="round" style={{ width: 84, height: 84 }} aria-label="Satırı izle" disabled={playing} onClick={() => playLine(clip.dictation, 1)}>
            <Icon name="speaker" size={40} />
          </button>
          <button className="round soft" style={{ width: 84, height: 84 }} aria-label="Yavaş izle" disabled={playing} onClick={() => playLine(clip.dictation, 0.75)}>
            <span className="speed">0.75×</span>
          </button>
        </div>
        {dictLine.t === null && <p className="muted small center">Bu kesitte zaman bilgisi yok: tüm sahne oynar, {dictLine.s} konuşmacısının satırını yakala.</p>}
        {!diff ? (
          <>
            <textarea className="write-box" rows={3} value={typed} placeholder="Duyduğun cümleyi yaz…" autoCapitalize="sentences" autoCorrect="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
            <div className="footer">
              <button className="secondary" onClick={() => check(true)}>
                Yazamadım
              </button>
              <button className="primary" disabled={!typed.trim()} onClick={() => check()}>
                Kontrol et
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={`feedback ${diff.every((w) => w.ok) ? 'good' : 'warn'}`}>
              <div className="title">
                <Icon name={diff.every((w) => w.ok) ? 'check' : 'bulb'} size={26} stroke={3} /> {diff.filter((w) => w.ok).length}/{diff.length} kelime
              </div>
              {typed.trim() && <span className="you">Sen: {typed.trim()}</span>}
              <p className="diff">
                {diff.map((w, i) => (
                  <span key={i} className={w.ok ? (w.typo ? 'hit typo' : 'hit') : 'miss'}>
                    {w.word}{' '}
                  </span>
                ))}
              </p>
            </div>
            <Continue good={diff.every((w) => w.ok)} onClick={() => setPhase('transcript')} />
          </>
        )}
      </div>
    );

  const missedSet = new Set(diff?.filter((w) => !w.ok).map((w) => w.word) ?? []);
  const vocab = Object.entries(clip.vocab).slice(0, 8);
  if (retell)
    return (
      <Retell
        kind="clip"
        id={clip.id}
        title={clip.title}
        lines={clip.lines.map((l) => `${l.s}: ${l.text}`)}
        cefr={clip.cefr}
        accent={settings.accent}
        onClose={() => setRetell(false)}
      />
    );
  return (
    <div className="step">
      <Coach mood="happy" say="İşte metin" />
      {player}
      {controls}
      <div className="row center">
        <button
          className="chip retell-chip"
          onClick={() => {
            yt.current?.stop();
            setRetell(true);
          }}
        >
          🗣 Anlat bakalım
        </button>
      </div>
      <div className="card transcript clip-transcript">
        {clip.lines.map((l, i) => (
          <button key={i} className={`t-line${playing && activeLine === i ? ' now' : ''}`} onClick={() => playLine(i)}>
            <span className={`spk spk-${l.s}`}>{l.s}</span>
            <span className="t-text">
              {i === clip.dictation
                ? l.text.split(/\s+/).map((w, j) => (
                    <span key={j} className={missedSet.has(w) ? 'miss' : undefined}>
                      {w}{' '}
                    </span>
                  ))
                : l.text}
              {l.t !== null && <small className="t-time">{fmtTime(l.t)}</small>}
            </span>
          </button>
        ))}
      </div>
      <p className="muted small center">Bir satıra dokun: o andan oynat.</p>
      {reasons && Object.keys(reasons).length > 0 && (
        <div className="card reasons">
          <p className="label">Neden kaçırdın?</p>
          {(Object.entries(reasons) as [MissReason, string[]][]).map(([k, words]) => (
            <div key={k} className="reason">
              <b>{REASON_TR[k].title}</b> <span className="bad">{words.slice(0, 6).join(', ')}</span>
              <p className="muted small">{REASON_TR[k].tip}</p>
            </div>
          ))}
        </div>
      )}
      {vocab.length > 0 && (
        <div className="word-chips">
          {vocab.map(([w, tr]) => (
            <div key={w} className="word-chip small vocab-row">
              <button className="link" onClick={() => void speak(w, { accent: settings.accent, rate: 0.8 })}>
                <b>{w}</b> <span className="muted">{tr}</span>
              </button>
              <AddWord en={w} tr={tr} example={clip.lines.find((l) => l.text.toLowerCase().includes(w.toLowerCase()))?.text} />
            </div>
          ))}
        </div>
      )}
      <Continue onClick={finish} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Kesit ekleme

function AddClip({ scene, onSaved, onCancel }: { scene: Scene | null; onSaved: (c: Clip) => void; onCancel: () => void }) {
  const [link, setLink] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [manual, setManual] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<PrepareError | null>(null);
  const [hasWorker, setHasWorker] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const player = useRef<YouTubeHandle>(null);
  useEffect(() => {
    void workerConfigured().then((ok) => {
      setHasWorker(ok);
      if (!ok) setManual(true);
    });
  }, []);

  const yt = parseYouTube(link);
  useEffect(() => {
    setDuration(null);
    if (yt?.t != null && !from) setFrom(fmtTime(yt.t));
  }, [yt?.videoId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Boş bırakılırsa: baştan sona (süre oynatıcıdan gelir)
  const start = parseTime(from) ?? 0;
  const end = parseTime(to) ?? duration;
  const badFrom = from.trim() !== '' && parseTime(from) === null;
  const badTo = to.trim() !== '' && parseTime(to) === null;
  const rangeErr =
    badFrom || badTo
      ? 'Zamanı 1.57 ya da 1:57 gibi yaz.'
      : end === null
        ? null
        : end <= start
          ? 'Bitiş başlangıçtan sonra olmalı.'
          : end - start > MAX_RANGE
            ? 'En çok 30 dakika: başlangıç ve bitiş seç.'
            : null;

  const paste = async () => {
    try {
      setLink(await navigator.clipboard.readText());
    } catch {
      setErr({ error: 'Panoya erişilemedi; bağlantıyı elle yapıştır.' });
    }
  };

  const mark = (which: 'from' | 'to') => {
    const t = fmtTime(player.current?.currentTime() ?? 0);
    if (which === 'from') setFrom(t);
    else setTo(t);
  };

  const prepare = async () => {
    if (!yt || rangeErr || end === null) return;
    setBusy('Hazırlanıyor…');
    setErr(null);
    const p: Prepared | PrepareError = manual
      ? await prepareFromTranscript(transcript, start, end)
      : await prepareFromVideo(yt.videoId, start, end, (d, n) => n > 1 && setBusy(`Hazırlanıyor… ${Math.min(d + 1, n)}/${n}`));
    setBusy(null);
    if ('error' in p) {
      setErr(p);
      return;
    }
    const c: Clip = {
      id: `${yt.videoId}-${Math.floor(start)}`,
      videoId: yt.videoId,
      start,
      end,
      ...p,
      title: p.title !== 'Sahne' ? p.title : scene ? scene.tr : `“${p.lines[0].text.split(/\s+/).slice(0, 5).join(' ').replace(/[.,!?]+$/, '')}…”`,
      domain: scene?.domain ?? 'social',
      addedAt: new Date().toISOString(),
      practiced: 0,
    };
    await saveClip(c);
    onSaved(c);
  };

  const whole = !from.trim() && !to.trim();
  return (
    <div className="step">
      <Coach mood="idle" say={scene ? `${scene.tr}: bağlantıyı yapıştır` : 'Sahnenin bağlantısını yapıştır'} />
      <div className="card clip-form">
        <label className="field">
          <span>YouTube bağlantısı</span>
          <div className="row">
            <input value={link} inputMode="url" placeholder="https://youtu.be/…" autoCapitalize="off" autoCorrect="off" onChange={(e) => setLink(e.target.value)} />
            <button className="chip" onClick={() => void paste()}>
              Yapıştır
            </button>
          </div>
        </label>
        {link && !yt && <p className="bad small">Bu bir YouTube bağlantısı değil.</p>}
        {yt && (
          <div className="clip-preview">
            <YouTube key={yt.videoId} ref={player} videoId={yt.videoId} start={yt.t ?? 0} controls onDuration={(d) => setDuration(Math.floor(d))} />
            <div className="row clip-mark">
              <button className="chip" onClick={() => mark('from')}>
                ⏱ Buradan başla
              </button>
              <button className="chip" onClick={() => mark('to')}>
                ⏱ Burada bitir
              </button>
            </div>
          </div>
        )}
        <div className="row clip-times">
          <label className="field">
            <span>Başlangıç (dk.sn)</span>
            <input value={from} placeholder="Baştan" inputMode="decimal" onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>Bitiş (dk.sn)</span>
            <input value={to} placeholder="Sona kadar" inputMode="decimal" onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <p className="muted small">
          {end === null
            ? yt
              ? 'Video süresi alınıyor…'
              : 'Boş bırakırsan videonun tamamı alınır.'
            : `${fmtTime(start)} – ${fmtTime(end)} · ${whole ? 'videonun tamamı' : `${fmtTime(end - start)}`}`}
          {rangeErr && <b className="bad"> · {rangeErr}</b>}
        </p>
        {manual && (
          <label className="field">
            <span>Transkript (YouTube: … → Transkripti göster → kopyala)</span>
            <textarea className="write-box clip-transcript-box" rows={6} value={transcript} placeholder={'0:12\nWhere were you last night?\n0:15\nI told you, I was working late.'} onChange={(e) => setTranscript(e.target.value)} />
          </label>
        )}
        {err && (
          <div className="clip-err">
            <p className="bad small">{err.error}</p>
            {!manual && <p className="muted small">Tekrar deneyebilir ya da aynı sahnenin başka bir yüklemesini seçebilirsin.</p>}
            {err.details && (
              <details className="muted small">
                <summary>Ayrıntı</summary>
                {err.details}
              </details>
            )}
          </div>
        )}
        {hasWorker && (
          <button className="link small" onClick={() => setManual((m) => !m)}>
            {manual ? 'Otomatik hazırla (yapay zekâ videoyu izlesin)' : 'Transkripti kendim yapıştıracağım'}
          </button>
        )}
      </div>
      <div className="footer">
        <button className="secondary" onClick={onCancel}>
          Vazgeç
        </button>
        <button className="primary" disabled={!yt || !!rangeErr || end === null || !!busy || (manual && transcript.trim().length < 20)} onClick={() => void prepare()}>
          {busy ?? (err && !manual ? 'Tekrar dene' : 'Hazırla')}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ana ekran: kütüphane + sahne önerileri

export default function Clips({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [scenePage, setScenePage] = useState(0);
  const [view, setView] = useState<{ k: 'list' } | { k: 'add'; scene: Scene | null } | { k: 'play'; clip: Clip } | { k: 'done'; clip: Clip; r: ListenRecord }>({ k: 'list' });
  const [scene, setScene] = useState<Scene | null>(null);
  const startedAt = useRef(new Date().toISOString());

  const reload = async () => setClips(sortClips(await listClips()));
  useEffect(() => {
    void (async () => {
      const s = await getSettings();
      setSettings(s);
      await reload();
      const f = await getFocus();
      setScenes(suggestScenes(listenLevel(s) as Cefr, f.listenDomain));
    })();
  }, []);

  const moreScenes = async () => {
    if (!settings) return;
    const next = scenePage + 1;
    setScenePage(next);
    setScenes(suggestScenes(listenLevel(settings) as Cefr, (await getFocus()).listenDomain, 6, next));
  };

  const done = async (clip: Clip, r: ListenRecord | null) => {
    if (!r) {
      setView({ k: 'list' });
      return;
    }
    const score = listenScore(r);
    const next = afterPractice(clip, score);
    await saveClip(next);
    await saveListen(r);
    await putSession({
      id: `${sessionDay()}-${Date.now()}-C`,
      day: sessionDay(),
      kind: 'clip',
      startedAt: startedAt.current,
      endedAt: new Date().toISOString(),
      speakingMs: 0,
      newItems: [],
      reviewed: 0,
      recallCorrect: r.qFirst,
      recallTotal: r.qTotal,
      rungUps: 0,
      scenarioSkipped: true,
      helpUsed: 0,
      reportLines: [`Sahne: ${clip.title} — ilk izleyişte ${r.qFirst}/${r.qTotal} soru.`, r.dictWords ? `Dikte: ${r.dictWords - r.dictMissed}/${r.dictWords} kelime.` : ''].filter(Boolean),
    });
    void getFocus(true);
    void backupToCloud().catch(() => undefined);
    sfx.finish();
    await reload();
    setView({ k: 'done', clip: next, r });
  };

  if (!settings) return null;

  if (view.k === 'play')
    return (
      <main className="session">
        <div className="topbar">
          <button className="ghost" onClick={() => setView({ k: 'list' })} aria-label="Çık">
            <Icon name="close" size={26} />
          </button>
          <div className="listen-head">
            <span className="pill blue small">Sahne</span>
            <span className="pill small">{view.clip.cefr}</span>
          </div>
        </div>
        <ClipPractice key={view.clip.id} clip={view.clip} settings={settings} onDone={(r) => void done(view.clip, r)} />
      </main>
    );

  if (view.k === 'add')
    return (
      <main className="session">
        <AddClip
          scene={view.scene}
          onCancel={() => setView({ k: 'list' })}
          onSaved={(c) => {
            void reload();
            setView({ k: 'play', clip: c });
          }}
        />
      </main>
    );

  if (view.k === 'done') {
    const { r, clip } = view;
    const dictPct = r.dictWords ? Math.round(((r.dictWords - r.dictMissed) / r.dictWords) * 100) : null;
    return (
      <main className="session">
        <div className="hero">
          <Bird mood="happy" size={120} say="Gerçek konuşma!" side="below" />
        </div>
        <div className="stats">
          <div className="stat blue">
            <Icon name="play" size={26} />
            <span className="v">{r.listens}</span>
            <span className="k">izleme</span>
          </div>
          <div className="stat mint">
            <Icon name="check" size={26} />
            <span className="v">{r.qTotal ? `${r.qFirst}/${r.qTotal}` : '—'}</span>
            <span className="k">ilk izleyişte doğru</span>
          </div>
          <div className="stat sun">
            <Icon name="pen" size={26} />
            <span className="v">{dictPct === null ? '—' : `%${dictPct}`}</span>
            <span className="k">dikte</span>
          </div>
        </div>
        <p className="muted center">Bu sahne {clip.due ? `${clip.due.slice(8, 10)}.${clip.due.slice(5, 7)}` : ''} tarihinde tekrar önüne gelecek.</p>
        <div className="footer">
          <button className="primary go" onClick={() => setView({ k: 'list' })}>
            Tamam
          </button>
        </div>
      </main>
    );
  }

  const today = sessionDay();
  const due = clips.filter((c) => c.practiced && isDue(c, today)).length;
  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <b className="clip-head">Sahneler</b>
      </div>
      <Bird mood="idle" size={90} say={clips.length ? (due ? `${due} sahne tekrar bekliyor` : 'Gerçek konuşmaya hazır mısın?') : 'Dizi ve filmlerden kısa sahneler'} />
      <button className="primary clip-add" onClick={() => setView({ k: 'add', scene })}>
        ＋ Sahne ekle
      </button>

      {clips.length > 0 && (
        <div className="clip-list">
          {clips.map((c) => (
            <div key={c.id} className="card clip-item">
              <button className="clip-open" onClick={() => setView({ k: 'play', clip: c })}>
                <img src={`https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`} alt="" loading="lazy" />
                <span className="clip-meta">
                  <b>{c.title}</b>
                  <small className="muted">
                    {c.cefr} · {fmtTime(c.end - c.start)} · {c.practiced ? `${c.practiced}× · %${Math.round((c.lastScore ?? 0) * 100)}` : 'yeni'}
                  </small>
                  {c.practiced > 0 && isDue(c, today) && <span className="pill small sun">tekrar</span>}
                </span>
              </button>
              <button
                className="ghost clip-del"
                aria-label="Sil"
                onClick={() => {
                  if (confirm(`“${c.title}” silinsin mi?`)) void deleteClip(c.id).then(reload);
                }}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="card clip-how">
        <p className="label">Sahne bul</p>
        <p className="muted small">Bir türe dokun → YouTube’da 1–3 dakikalık bir sahne seç → Paylaş → Bağlantıyı kopyala → buraya dön, “Sahne ekle”.</p>
        <div className="word-chips">
          {scenes.map((s) => (
            <a key={s.id} className={`word-chip small${scene?.id === s.id ? ' on' : ''}`} href={searchUrl(s)} target="_blank" rel="noreferrer" onClick={() => setScene(s)}>
              <b>{s.tr}</b> <span className="muted">{s.cefr} · {DOMAIN_TR[s.domain] ?? s.domain}</span>
            </a>
          ))}
        </div>
        <button className="chip more-scenes" onClick={() => void moreScenes()}>
          ↻ Başka sahneler
        </button>
      </div>
    </main>
  );
}
