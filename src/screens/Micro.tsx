// Kulak eğitimi (mikro beceriler): dinle → seç → farkı duy.
import { useEffect, useRef, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import { backupToCloud } from '../lib/api';
import { getMeta, putSession } from '../lib/db';
import { sessionDay } from '../lib/day';
import { buildMicroSet, MICRO_TR, saveMicro, type MicroItem, type MicroKind, type MicroRecord } from '../lib/micro';
import { sfx } from '../lib/sfx';
import { speak, stopSpeaking } from '../lib/voice';
import { getFocus } from '../lib/weakness';
import { Coach, Continue } from './steps';

const ACCENT_TR: Record<string, string> = { 'en-US': 'ABD', 'en-GB': 'İngiliz', 'en-AU': 'Avustralya', 'en-IN': 'Hint' };

function MicroStep({ item, onDone }: { item: MicroItem; onDone: (ok: boolean) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [listens, setListens] = useState(0);

  const play = async (rate = item.rate) => {
    setPlaying(true);
    setListens((n) => n + 1);
    await speak(item.say, { accent: item.accent, rate });
    setPlaying(false);
  };
  const playBoth = async () => {
    if (!item.contrast) return;
    setPlaying(true);
    await speak(item.contrast[0], { accent: item.accent, rate: item.rate * 0.9 });
    await new Promise((r) => setTimeout(r, 450));
    await speak(item.contrast[1], { accent: item.accent, rate: item.rate * 0.9 });
    setPlaying(false);
  };
  useEffect(() => {
    void play();
    return () => stopSpeaking();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ok = picked === item.answer;
  const pick = (i: number) => {
    if (picked !== null) return;
    stopSpeaking();
    setPicked(i);
    if (i === item.answer) sfx.correct();
    else sfx.wrong();
  };

  return (
    <div className="step">
      <Coach mood={playing ? 'talk' : picked === null ? 'listen' : ok ? 'happy' : 'think'} say={picked === null ? item.prompt : ok ? 'Doğru duydun!' : 'Farkı dinle'} />
      <div className="card micro-card">
        <span className="micro-kind">
          {MICRO_TR[item.kind]}
          {item.accent !== 'en-US' && item.accent !== 'en-GB' ? ` · ${ACCENT_TR[item.accent]} aksanı` : ''}
        </span>
        {item.show && <p className="micro-show">{picked === null ? item.show : item.say}</p>}
        <div className="row center">
          <button className="round" style={{ width: 64, height: 64 }} aria-label="Dinle" disabled={playing} onClick={() => void play()}>
            <Icon name="speaker" size={30} />
          </button>
          <button className="round soft" style={{ width: 64, height: 64 }} aria-label="Yavaş dinle" disabled={playing} onClick={() => void play(0.7)}>
            <span className="speed">0.7×</span>
          </button>
        </div>
      </div>
      <div className={`options${item.options.every((o) => o.length < 12) ? ' micro-grid' : ''}`}>
        {item.options.map((o, i) => (
          <button key={i} className={picked === null ? 'opt' : i === item.answer ? 'opt right' : i === picked ? 'opt wrong' : 'opt'} disabled={picked !== null || (playing && listens < 2)} onClick={() => pick(i)}>
            {o}
          </button>
        ))}
      </div>
      {picked !== null && (
        <>
          <div className={`card micro-explain${ok ? ' good' : ''}`}>
            <p>{item.explain}</p>
            {item.contrast && (
              <button className="secondary" disabled={playing} onClick={() => void playBoth()}>
                <Icon name="speaker" size={20} /> İkisini art arda dinle
              </button>
            )}
          </div>
          <Continue good={ok} onClick={() => onDone(ok)} />
        </>
      )}
    </div>
  );
}

export default function Micro({ onExit }: { onExit: () => void }) {
  const [items, setItems] = useState<MicroItem[]>([]);
  const [index, setIndex] = useState(0);
  const [recs, setRecs] = useState<(MicroRecord & { kind: MicroKind })[]>([]);
  const [summary, setSummary] = useState(false);
  const startedAt = useRef(new Date().toISOString());

  useEffect(() => {
    void (async () => {
      const f = await getFocus();
      const pron = Object.entries((await getMeta('pronIssues')) ?? {})
        .filter(([, v]) => v.count >= 2)
        .map(([w]) => w);
      setItems(
        await buildMicroSet(10, {
          keys: f.micro ?? [],
          numbers: f.listenReason === 'number',
          linked: f.listenReason === 'linked' || f.listenReason === 'speed',
          accent: f.listenReason === 'accent',
          pronWords: pron,
        }),
      );
    })();
  }, []);

  const done = async (ok: boolean | null) => {
    const it = items[index];
    const all = ok === null ? recs : [...recs, { day: sessionDay(), key: it.key, ok, kind: it.kind }];
    setRecs(all);
    if (index + 1 < items.length) return setIndex(index + 1);
    if (all.length) {
      await saveMicro(all.map(({ day, key, ok }) => ({ day, key, ok })));
      await putSession({
        id: `${sessionDay()}-${Date.now()}-M`,
        day: sessionDay(),
        kind: 'micro',
        startedAt: startedAt.current,
        endedAt: new Date().toISOString(),
        speakingMs: 0,
        newItems: [],
        reviewed: 0,
        recallCorrect: all.filter((r) => r.ok).length,
        recallTotal: all.length,
        rungUps: 0,
        scenarioSkipped: true,
        helpUsed: 0,
        reportLines: [`Kulak eğitimi: ${all.filter((r) => r.ok).length}/${all.length} doğru.`],
      });
      void getFocus(true);
      void backupToCloud().catch(() => undefined);
    }
    sfx.finish();
    setSummary(true);
  };

  if (!items.length) return null;

  if (summary) {
    const kinds = (Object.keys(MICRO_TR) as MicroKind[]).map((k) => ({ k, n: recs.filter((r) => r.kind === k).length, ok: recs.filter((r) => r.kind === k && r.ok).length })).filter((x) => x.n);
    const right = recs.filter((r) => r.ok).length;
    return (
      <main className="session">
        <div className="hero">
          <Bird mood="happy" size={120} say={right >= recs.length * 0.8 ? 'Kulağın keskinleşiyor!' : 'Kulak alışır, devam!'} side="below" />
        </div>
        <div className="stats">
          <div className="stat mint">
            <Icon name="ear" size={24} />
            <span className="v">
              {right}/{recs.length}
            </span>
            <span className="k">doğru</span>
          </div>
        </div>
        <div className="card micro-sum">
          {kinds.map((x) => (
            <div key={x.k} className="micro-row">
              <span>{MICRO_TR[x.k]}</span>
              <div className="weak-meter">
                <span style={{ width: `${Math.round((x.ok / x.n) * 100)}%`, background: x.ok / x.n >= 0.7 ? 'var(--mint)' : 'var(--coral)' }} />
              </div>
              <b>
                {x.ok}/{x.n}
              </b>
            </div>
          ))}
        </div>
        <div className="footer">
          <button className="primary go" onClick={onExit}>
            Tamam
          </button>
        </div>
      </main>
    );
  }

  const it = items[index];
  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <div className="progress">
          <div style={{ width: `${Math.round((index / items.length) * 100)}%` }} />
        </div>
        <button className="chip skip" onClick={() => void done(null)} aria-label="Bu soruyu geç">
          Geç ›
        </button>
      </div>
      <MicroStep key={`${index}-${it.say}`} item={it} onDone={(ok) => void done(ok)} />
    </main>
  );
}
