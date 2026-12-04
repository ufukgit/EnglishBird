// Dinleme oturumu: yazısız dinle → sorular (gerekirse bir daha dinle) → dikte → metin + "neden kaçırdın".
import { useEffect, useMemo, useRef, useState } from 'react';
import translateTpl from '../../content/prompts/listen-tr.md?raw';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import Retell from '../components/Retell';
import { getDrillCache, getSettings, putDrillCache, putSession, setMeta, type Settings } from '../lib/db';
import { sessionDay, shuffle } from '../lib/day';
import { chatJson, fill } from '../lib/llm';
import { workerConfigured, backupToCloud } from '../lib/api';
import {
  dictationDiff,
  FORMAT_TR,
  itemRate,
  listenLevel,
  NOISE_TR,
  pickListening,
  playLines,
  REASON_TR,
  reasonFor,
  saveListen,
  startNoise,
  stopNoise,
  type DictWord,
  type ListeningItem,
  type ListenRecord,
  type MissReason,
  type PlayHandle,
} from '../lib/listening';
import { listenScore, trackPractice } from '../lib/placement';
import { sfx } from '../lib/sfx';
import { speak } from '../lib/voice';
import type { Cefr } from '../lib/types';
import { Coach, Continue } from './steps';

const RATES = [0.75, 1, 1.25];

/** Oynatıcı: aynı anda tek ses; ekran kapanınca durur. */
function usePlayer(item: ListeningItem, noiseOn: boolean) {
  const h = useRef<PlayHandle | null>(null);
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState(-1);
  const stop = () => {
    h.current?.stop();
    h.current = null;
    stopNoise();
    setPlaying(false);
    setLine(-1);
  };
  const play = async (rate: number, from?: number, to?: number) => {
    stop();
    setPlaying(true);
    if (noiseOn) startNoise(item.noise);
    const handle = playLines(item, rate, { from, to, onLine: setLine });
    h.current = handle;
    await handle.done;
    if (h.current === handle) {
      stopNoise();
      setPlaying(false);
      h.current = null;
    }
  };
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps
  return { play, stop, playing, line };
}

interface QState {
  order: number[]; // seçeneklerin karışık sırası (0 = doğru)
  picked: number[]; // denenen seçenekler
  done: boolean;
  firstOk: boolean;
}

/** test: seviye testi modu — hız sabit, her soruya tek hak, en fazla iki dinleyiş, metin ekranı yok. */
export function ListenItemStep({ item, settings, onRate, onDone, test }: { item: ListeningItem; settings: Settings; onRate?: (r: number) => void; onDone: (r: ListenRecord) => void; test?: boolean }) {
  const [phase, setPhase] = useState<'intro' | 'questions' | 'dictation' | 'transcript'>('intro');
  const [noiseOn, setNoiseOn] = useState(item.noise !== 'none');
  const userRate = test ? 1 : (settings.listenRate ?? 1);
  const rate = itemRate(item, userRate);
  const { play, stop, playing, line } = usePlayer(item, noiseOn);
  const [listens, setListens] = useState(0);
  const [qs, setQs] = useState<QState[]>(() => item.questions.map((q) => ({ order: shuffle(q.options.map((_, i) => i)), picked: [], done: false, firstOk: false })));
  const [unlocked, setUnlocked] = useState(true); // yanlıştan sonra bir daha dinleyince açılır
  const [typed, setTyped] = useState('');
  const [diff, setDiff] = useState<DictWord[] | null>(null);
  const [tr, setTr] = useState<string[] | null>(null);
  const [trBusy, setTrBusy] = useState(false);
  const [retell, setRetell] = useState(false);
  const level = listenLevel(settings) as Cefr;
  const dictLine = item.lines[item.dictation];

  const listen = async () => {
    setListens((n) => n + 1);
    setUnlocked(true);
    await play(rate);
    if (phase === 'intro') setPhase('questions');
  };

  const answer = (qi: number, opt: number) => {
    setQs((all) =>
      all.map((q, i) => {
        if (i !== qi || q.done || q.picked.includes(opt)) return q;
        const picked = [...q.picked, opt];
        const ok = opt === 0;
        if (ok) sfx.correct();
        else sfx.wrong();
        return { ...q, picked, done: ok || picked.length >= (test ? 1 : 2), firstOk: ok && picked.length === 1 };
      }),
    );
    if (opt !== 0 && !test) setUnlocked(false);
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
      const r = reasonFor(w.word, item, dictLine.accent, { level, rate, userAccent: settings.accent });
      (out[r] ??= []).push(w.word.replace(/[.,!?;:"]+$/g, ''));
    }
    return out;
  }, [diff, item, dictLine.accent, level, rate, settings.accent]);

  const translate = async () => {
    if (tr || trBusy) return;
    setTrBusy(true);
    const key = `${item.id}-tr`;
    const cached = (await getDrillCache(key))?.drills as string[] | undefined;
    if (cached?.length === item.lines.length) {
      setTr(cached);
      setTrBusy(false);
      return;
    }
    try {
      const r = await chatJson<{ lines: string[] }>(
        [{ role: 'user', content: fill(translateTpl, { lines: item.lines.map((l) => l.text).join('\n'), count: item.lines.length }) }],
        'content',
        900,
      );
      if (r.lines?.length) {
        setTr(r.lines);
        await putDrillCache({ id: key, day: sessionDay(), drills: r.lines });
      }
    } catch {
      /* çeviri yoksa metin yine görünür */
    }
    setTrBusy(false);
  };

  const finish = () => {
    stop();
    const missed = diff?.filter((w) => !w.ok).map((w) => w.word) ?? [];
    onDone({
      id: item.id,
      day: sessionDay(),
      at: new Date().toISOString(),
      cefr: item.cefr,
      domain: item.domain,
      rate,
      listens,
      qFirst: qs.filter((q) => q.firstOk).length,
      qTotal: qs.length,
      dictWords: diff?.length ?? 0,
      dictMissed: missed.length,
      reasons: Object.fromEntries(Object.entries(reasons ?? {}).map(([k, v]) => [k, v!.length])),
      missed,
    });
  };

  const header = (
    <div className="listen-head">
      <span className="pill blue small">{FORMAT_TR[item.format]}</span>
      <span className="pill small">{item.cefr}</span>
      {item.noise !== 'none' && <span className="pill small">{NOISE_TR[item.noise]}</span>}
    </div>
  );

  const rateChips = test ? null : (
    <div className="row center rate-row">
      {RATES.map((r) => (
        <button key={r} className="chip" aria-pressed={userRate === r} onClick={() => onRate?.(r)}>
          {r}×
        </button>
      ))}
      {item.noise !== 'none' && (
        <button className="chip" aria-pressed={noiseOn} onClick={() => setNoiseOn((x) => !x)}>
          Gürültü
        </button>
      )}
    </div>
  );

  if (phase === 'intro')
    return (
      <div className="step">
        <Coach mood={playing ? 'listen' : 'idle'} say={playing ? 'Dinle…' : 'Yazı yok. Sadece dinle!'} />
        {header}
        <div className="card listen-card">
          <p className="listen-title">{item.title}</p>
          <p className="muted">
            <Icon name="flag" size={18} /> {item.task}
          </p>
        </div>
        {rateChips}
        <div className="listen-row">
          <button className={`round big-play${playing ? ' pulse' : ''}`} aria-label="Dinle" disabled={playing} onClick={() => void listen()}>
            <Icon name={playing ? 'ear' : 'play'} size={46} />
          </button>
        </div>
        {playing && <SpeakerDots item={item} line={line} />}
      </div>
    );

  if (phase === 'questions')
    return (
      <div className="step">
        <Coach mood={allDone ? 'happy' : hasLocked && !unlocked ? 'think' : 'listen'} say={allDone ? 'Şimdi dikte!' : hasLocked && !unlocked ? 'Bir daha dinle!' : 'Cevapla'} />
        {header}
        {qs.map((q, qi) => {
          const src = item.questions[qi];
          return (
            <div key={qi} className="card q-card">
              <p className="q-text">{src.q}</p>
              <div className="options">
                {q.order.map((o) => {
                  const cls = q.picked.includes(o) ? (o === 0 ? 'opt right' : 'opt wrong') : q.done && o === 0 ? 'opt right' : 'opt';
                  return (
                    <button key={o} className={cls} disabled={q.done || q.picked.includes(o) || (!unlocked && q.picked.length > 0) || playing} onClick={() => answer(qi, o)}>
                      {src.options[o]}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {(!test || (listens < 2 && !allDone)) && (
          <div className="row center">
            <button className="secondary" disabled={playing} onClick={() => void listen()}>
              <Icon name="speaker" size={20} /> Bir daha dinle
            </button>
          </div>
        )}
        {playing && <SpeakerDots item={item} line={line} />}
        {allDone && <Continue good={qs.every((q) => q.firstOk)} onClick={() => setPhase('dictation')} />}
      </div>
    );

  if (phase === 'dictation')
    return (
      <div className="step">
        <Coach mood={!diff ? 'listen' : diff.every((w) => w.ok) ? 'happy' : 'think'} say={!diff ? 'Duyduğunu yaz!' : diff.every((w) => w.ok) ? 'Tamamını yakaladın!' : 'Kaçanlar kırmızı'} />
        <div className="listen-row">
          <button className="round" style={{ width: 84, height: 84 }} aria-label="Satırı dinle" disabled={playing} onClick={() => void play(rate, item.dictation, item.dictation)}>
            <Icon name="speaker" size={40} />
          </button>
          <button className="round soft" style={{ width: 84, height: 84 }} aria-label="Yavaş dinle" disabled={playing} onClick={() => void play(+(rate * 0.75).toFixed(2), item.dictation, item.dictation)}>
            <span className="speed">0.75×</span>
          </button>
        </div>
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
              {diff.some((w) => w.typo) && <p className="muted small">Altı çizililer: doğru duydun, yazımı biraz farklı.</p>}
            </div>
            <Continue good={diff.every((w) => w.ok)} onClick={() => (test ? finish() : setPhase('transcript'))} />
          </>
        )}
      </div>
    );

  // Metin + neden kaçırdın
  const missedSet = new Set(diff?.filter((w) => !w.ok).map((w) => w.word) ?? []);
  const hard = Object.entries(item.vocab)
    .filter(([, l]) => l === '?' || ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(l) > ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(level))
    .map(([w]) => w)
    .slice(0, 8);
  if (retell)
    return (
      <Retell
        kind="listen"
        id={item.id}
        title={item.title}
        lines={item.lines.map((l) => `${l.s}: ${l.text}`)}
        cefr={item.cefr}
        accent={settings.accent}
        onClose={() => setRetell(false)}
      />
    );
  return (
    <div className="step">
      <Coach mood="happy" say="İşte metin" />
      <div className="row center">
        <button className="chip" disabled={playing} onClick={() => void play(rate)}>
          <Icon name="speaker" size={18} /> Tümünü dinle
        </button>
        {playing ? (
          <button className="chip" onClick={stop}>
            Durdur
          </button>
        ) : null}
        <WorkerOnly>
          <button className="chip" aria-pressed={!!tr} disabled={trBusy} onClick={() => void translate()}>
            🇹🇷 {trBusy ? '…' : 'Türkçesi'}
          </button>
          {!test && (
            <button
              className="chip retell-chip"
              onClick={() => {
                stop();
                setRetell(true);
              }}
            >
              🗣 Anlat bakalım
            </button>
          )}
        </WorkerOnly>
      </div>
      <div className="card transcript">
        {item.lines.map((l, i) => (
          <button key={i} className={`t-line${line === i ? ' now' : ''}`} onClick={() => void play(rate, i, i)}>
            <span className={`spk spk-${l.s}`}>{l.s}</span>
            <span className="t-text">
              {i === item.dictation
                ? l.text.split(/\s+/).map((w, j) => (
                    <span key={j} className={missedSet.has(w) ? 'miss' : undefined}>
                      {w}{' '}
                    </span>
                  ))
                : l.text}
              {tr?.[i] && <small className="tr-line">🇹🇷 {tr[i]}</small>}
            </span>
          </button>
        ))}
      </div>
      <p className="muted small center">Bir satıra dokun: sadece onu dinle.</p>
      {reasons && Object.keys(reasons).length > 0 && (
        <div className="card reasons">
          <p className="label">Neden kaçırdın?</p>
          {(Object.entries(reasons) as [MissReason, string[]][]).map(([k, words]) => (
            <div key={k} className="reason">
              <b>{REASON_TR[k].title}</b> <span className="bad">{words.slice(0, 6).join(', ')}{words.length > 6 ? ` +${words.length - 6}` : ''}</span>
              <p className="muted small">{REASON_TR[k].tip}</p>
            </div>
          ))}
        </div>
      )}
      {hard.length > 0 && (
        <div className="word-chips">
          {hard.map((w) => (
            <button key={w} className="word-chip small" onClick={() => void speak(w, { accent: item.accent, rate: 0.8 })}>
              <b>{w}</b>
            </button>
          ))}
        </div>
      )}
      <Continue onClick={finish} />
    </div>
  );
}

function SpeakerDots({ item, line }: { item: ListeningItem; line: number }) {
  const speakers = [...new Set(item.lines.map((l) => l.s))];
  const now = line >= 0 ? item.lines[line].s : null;
  return (
    <div className="speakers">
      {speakers.map((s) => (
        <span key={s} className={`spk spk-${s}${now === s ? ' talking' : ''}`}>
          {s}
        </span>
      ))}
    </div>
  );
}

function WorkerOnly({ children }: { children: React.ReactNode }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    void workerConfigured().then(setOk);
  }, []);
  return ok ? <>{children}</> : null;
}

// ---------------------------------------------------------------------------

export default function Listen({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [queue, setQueue] = useState<ListeningItem[]>([]);
  const [index, setIndex] = useState(0);
  const [records, setRecords] = useState<ListenRecord[]>([]);
  const [summary, setSummary] = useState(false);
  const sessionId = useRef(`${sessionDay()}-${Date.now()}-L`);
  const startedAt = useRef(new Date().toISOString());

  useEffect(() => {
    void (async () => {
      setSettings(await getSettings());
      setQueue(await pickListening(2));
    })();
  }, []);

  const setRate = async (r: number) => {
    const next = { ...(await getSettings()), listenRate: r };
    await setMeta('settings', next);
    setSettings(next);
  };

  const saveSession = async (recs: ListenRecord[]) => {
    const qf = recs.reduce((n, r) => n + r.qFirst, 0);
    const qt = recs.reduce((n, r) => n + r.qTotal, 0);
    const dw = recs.reduce((n, r) => n + r.dictWords, 0);
    const dm = recs.reduce((n, r) => n + r.dictMissed, 0);
    await putSession({
      id: sessionId.current,
      day: sessionDay(),
      kind: 'listening',
      startedAt: startedAt.current,
      endedAt: new Date().toISOString(),
      speakingMs: 0,
      newItems: [],
      reviewed: 0,
      recallCorrect: qf,
      recallTotal: qt,
      rungUps: 0,
      scenarioSkipped: true,
      helpUsed: 0,
      reportLines: [`${recs.length} dinleme: ilk dinleyişte ${qf}/${qt} soru.`, dw ? `Dikte: ${dw - dm}/${dw} kelime yakaladın.` : ''].filter(Boolean),
    });
    void backupToCloud().catch(() => undefined);
  };

  const done = async (r: ListenRecord | null) => {
    const recs = r ? [...records, r] : records;
    if (r) {
      await saveListen(r);
      await trackPractice('listen', listenScore(r));
      setRecords(recs);
    }
    if (index + 1 < queue.length) setIndex(index + 1);
    else {
      if (recs.length) await saveSession(recs);
      sfx.finish();
      setSummary(true);
    }
  };

  const more = async () => {
    const extra = await pickListening(1, undefined, queue.map((q) => q.id));
    if (!extra.length) return;
    setQueue([...queue, ...extra]);
    setIndex(queue.length);
    setSummary(false);
  };

  if (!settings) return null;
  if (!queue.length)
    return (
      <main className="session">
        <Bird mood="sad" size={110} say="Dinleme metni yok" />
        <div className="footer">
          <button className="primary" onClick={onExit}>
            Tamam
          </button>
        </div>
      </main>
    );

  if (summary) {
    const qf = records.reduce((n, r) => n + r.qFirst, 0);
    const qt = records.reduce((n, r) => n + r.qTotal, 0);
    const dw = records.reduce((n, r) => n + r.dictWords, 0);
    const dm = records.reduce((n, r) => n + r.dictMissed, 0);
    const reasonTotals: Partial<Record<MissReason, number>> = {};
    for (const r of records) for (const [k, v] of Object.entries(r.reasons)) reasonTotals[k as MissReason] = (reasonTotals[k as MissReason] ?? 0) + (v ?? 0);
    const top = (Object.entries(reasonTotals) as [MissReason, number][]).sort((a, b) => b[1] - a[1])[0];
    return (
      <main className="session">
        <div className="hero">
          <Bird mood="happy" size={130} say="Kulakların açıldı!" side="below" />
        </div>
        <div className="stats">
          <div className="stat blue">
            <Icon name="ear" size={26} />
            <span className="v">{records.length}</span>
            <span className="k">dinleme</span>
          </div>
          <div className="stat mint">
            <Icon name="check" size={26} />
            <span className="v">{qt ? `${qf}/${qt}` : '—'}</span>
            <span className="k">ilk dinleyişte doğru</span>
          </div>
          <div className="stat sun">
            <Icon name="pen" size={26} />
            <span className="v">{dw ? `%${Math.round(((dw - dm) / dw) * 100)}` : '—'}</span>
            <span className="k">dikte</span>
          </div>
        </div>
        {top && (
          <div className="card report">
            <p>
              En çok kaçırma nedeni: <b>{REASON_TR[top[0]].title}</b>
            </p>
            <p className="muted small">{REASON_TR[top[0]].tip}</p>
          </div>
        )}
        <div className="footer">
          <button className="secondary" onClick={() => void more()}>
            Bir tane daha
          </button>
          <button className="primary go" onClick={onExit}>
            Tamam
          </button>
        </div>
      </main>
    );
  }

  const item = queue[index];
  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <div className="progress">
          <div style={{ width: `${Math.round((index / queue.length) * 100)}%` }} />
        </div>
        <button className="chip skip" onClick={() => void done(null)} aria-label="Bu dinlemeyi geç">
          Geç ›
        </button>
      </div>
      {index === 0 && <p className="muted small center">🔇 Ses yoksa sessiz modu kapat</p>}
      <ListenItemStep key={item.id} item={item} settings={settings} onRate={(r) => void setRate(r)} onDone={(r) => void done(r)} />
    </main>
  );
}
