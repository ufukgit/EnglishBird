// Taklit (shadowing): dinle → hemen tekrar et → kelimeler + tonlama eğrisi, vurgu, ritim.
import { useEffect, useRef, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import TalkButton from '../components/TalkButton';
import { PronunciationBox } from '../components/SpeechCheck';
import { backupToCloud } from '../lib/api';
import { getSettings, putSession, type Settings } from '../lib/db';
import { sessionDay } from '../lib/day';
import { diffSentence } from '../lib/pronounce';
import { analyseRecording, target, type ProsodyResult } from '../lib/prosody';
import { pickShadow, saveShadow, toRecord, type ShadowLine, type ShadowRecord } from '../lib/shadow';
import { getTodayPlan } from '../lib/srs';
import { sfx } from '../lib/sfx';
import { speak, stopSpeaking, type HeardResult } from '../lib/voice';
import { getFocus } from '../lib/weakness';
import { Coach, Continue, Diff } from './steps';

// ---------------------------------------------------------------------------
// Cümle: vurgulu kelimeler kalın, odak altı çizili, sonda tonlama oku

export function MarkedSentence({ text }: { text: string }) {
  const t = target(text);
  let k = 0;
  const parts = text.split(/(\s+)/);
  return (
    <p className="shadow-text">
      {parts.map((p, i) => {
        if (/^\s+$/.test(p) || !p) return p;
        const w = t.words[k++];
        return (
          <span key={i} className={w?.focus ? 'focus' : w?.content ? 'stress' : undefined}>
            {p}
          </span>
        );
      })}
      <span className={`tone ${t.final}`} aria-label={t.final === 'rise' ? 'sonda yükselir' : 'sonda düşer'}>
        {t.final === 'rise' ? '↗' : '↘'}
      </span>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Tonlama grafiği

export function ProsodyChart({ r }: { r: ProsodyResult }) {
  const W = 320,
    H = 150,
    PAD = 10,
    BASE = 112;
  const t0 = r.span[0] - 0.1,
    t1 = r.span[1] + 0.25;
  const x = (t: number) => PAD + ((t - t0) / Math.max(0.3, t1 - t0)) * (W - 2 * PAD);
  const y = (st: number) => 8 + ((9 - Math.max(-9, Math.min(9, st))) / 18) * (BASE - 16);
  // Kullanıcı eğrisi: boşluklarda kır
  const segs: string[] = [];
  let cur: string[] = [];
  r.curve.forEach((c, i) => {
    if (i && c.t - r.curve[i - 1].t > 0.06) {
      if (cur.length > 1) segs.push(cur.join(' '));
      cur = [];
    }
    cur.push(`${x(c.t).toFixed(1)},${y(c.st).toFixed(1)}`);
  });
  if (cur.length > 1) segs.push(cur.join(' '));
  const tgt = r.targetCurve.map((c) => `${x(c.t).toFixed(1)},${y(c.st).toFixed(1)}`).join(' ');
  return (
    <svg className="prosody-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Tonlama eğrisi: kalın şerit hedef, ince çizgi senin sesin">
      <line x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} className="pc-mid" />
      <polyline points={tgt} className="pc-target" />
      {segs.map((s, i) => (
        <polyline key={i} points={s} className="pc-user" />
      ))}
      {r.marks.map((m, i) => (
        <text key={i} x={x((m.t0 + m.t1) / 2)} y={BASE + 18 + (i % 2) * 14} textAnchor="middle" className={`pc-word${m.content ? ' content' : ''}${m.focus ? ' focus' : ''}${m.hit === true ? ' hit' : m.hit === false ? ' miss' : ''}`}>
          {m.w.replace(/[.,!?]/g, '')}
        </text>
      ))}
    </svg>
  );
}

const LIVELY = { flat: { t: 'Tekdüze', c: 'bad' }, ok: { t: 'İyi', c: 'ok' }, lively: { t: 'Canlı', c: 'ok' } } as const;
const PACE = { slow: { t: 'Yavaş', c: 'bad' }, ok: { t: 'İyi', c: 'ok' }, fast: { t: 'Aceleci', c: 'bad' } } as const;

export function ProsodyChips({ r }: { r: ProsodyResult }) {
  return (
    <>
      <div className="pchips">
        <span className={`pchip ${r.finalOk ? 'ok' : 'bad'}`}>
          <b>{r.expectedFinal === 'rise' ? '↗' : '↘'}</b> Son {r.finalOk ? '✓' : r.final === 'flat' ? 'düz kaldı' : r.final === 'rise' ? 'yükseldi' : 'düştü'}
        </span>
        <span className={`pchip ${LIVELY[r.lively].c}`}>
          <b>〰</b> {LIVELY[r.lively].t}
        </span>
        <span className={`pchip ${r.stressHit >= Math.ceil(r.stressTotal * 0.6) ? 'ok' : 'bad'}`}>
          <b>●</b> Vurgu {r.stressHit}/{r.stressTotal}
        </span>
        <span className={`pchip ${PACE[r.pace].c}`}>
          <b>⏱</b> {PACE[r.pace].t}
        </span>
      </div>
      <ul className="ptips">
        {!r.finalOk && <li>{r.expectedFinal === 'rise' ? 'Evet/hayır sorusu: son kelimede sesini yukarı çek ↗' : 'Cümle sonunda sesini aşağı bırak ↘ — Türkçedeki gibi düz bitirme.'}</li>}
        {r.lively === 'flat' && <li>Sesin çok düz. Kalın kelimelerde sesini biraz yükselt, aradakileri hızlı ve hafif geç.</li>}
        {r.missedStress.length > 0 && r.stressHit < r.stressTotal && <li>Daha belirgin söyle: {r.missedStress.slice(0, 4).join(', ')}</li>}
        {r.pauses.length > 0 && <li>Burada durma, bağla: {r.pauses.join(' · ')}</li>}
        {r.pace === 'slow' && !r.pauses.length && <li>Modelden epey yavaşsın; kelimeleri birbirine bağlayarak söyle.</li>}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------------------

function ShadowStep({ line, settings, onDone }: { line: ShadowLine; settings: Settings; onDone: (r: ShadowRecord, ms: number) => void }) {
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [pros, setPros] = useState<ProsodyResult | null | 'busy'>(null);
  const [playing, setPlaying] = useState(false);
  const [tries, setTries] = useState(0);
  const modelMs = useRef<number | null>(null);
  const spoken = useRef(0);

  const play = async (rate = 1) => {
    setPlaying(true);
    const t = performance.now();
    await speak(line.text, { accent: settings.accent, rate });
    if (rate === 1) modelMs.current = performance.now() - t;
    setPlaying(false);
  };
  useEffect(() => {
    void play();
    return () => stopSpeaking();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onHeard = async (h: HeardResult) => {
    setHeard(h);
    setTries((n) => n + 1);
    spoken.current += h.durationMs;
    const d = diffSentence(h.transcript, line.text);
    if (!d.missing.length) sfx.correct();
    setPros('busy');
    setPros(await analyseRecording(h.audio, h.words, line.text, modelMs.current));
  };

  const wordsOk = heard ? 1 - diffSentence(heard.transcript, line.text).missing.length / Math.max(1, target(line.text).words.length) : 0;
  const p = pros === 'busy' ? null : pros;
  const good = wordsOk > 0.85 && (!p || (p.finalOk && p.lively !== 'flat'));
  return (
    <div className="step">
      <Coach mood={playing ? 'talk' : !heard ? 'listen' : good ? 'happy' : 'think'} say={playing ? 'Dinle…' : !heard ? 'Aynen tekrar et!' : good ? 'Çok benzedi!' : 'Bir daha dene?'} />
      <div className="card shadow-card">
        <MarkedSentence text={line.text} />
        <div className="row center">
          <button className="round" style={{ width: 64, height: 64 }} aria-label="Dinle" disabled={playing} onClick={() => void play()}>
            <Icon name="speaker" size={30} />
          </button>
          <button className="round soft" style={{ width: 64, height: 64 }} aria-label="Yavaş dinle" disabled={playing} onClick={() => void play(0.75)}>
            <span className="speed">0.75×</span>
          </button>
        </div>
      </div>
      {!heard ? (
        <TalkButton mode={settings.micMode} onResult={(h) => void onHeard(h)} disabled={playing} />
      ) : (
        <>
          <div className="card">
            <Diff heard={heard.transcript} model={line.text} />
            {pros === 'busy' && <p className="muted small center">Tonlama çiziliyor…</p>}
            {p && (
              <>
                <ProsodyChart r={p} />
                <p className="muted small center pc-legend">
                  <span className="lg-target" /> hedef <span className="lg-user" /> sen
                </p>
                <ProsodyChips r={p} />
              </>
            )}
            {pros === null && heard.transcript && <p className="muted small">Tonlama grafiği için Whisper gerekli (Ayarlar → Ses tanıma).</p>}
          </div>
          {settings.pron && heard.audio && <PronunciationBox audio={heard.audio} target={line.text} accent={settings.accent} compact />}
          <div className="footer">
            <button
              className="secondary"
              onClick={() => {
                setHeard(null);
                setPros(null);
                void play();
              }}
            >
              Bir daha
            </button>
            <Continue good={good} onClick={() => onDone(toRecord(line, wordsOk, tries, p), spoken.current)} />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

export default function Shadow({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [lines, setLines] = useState<ShadowLine[]>([]);
  const [index, setIndex] = useState(0);
  const [recs, setRecs] = useState<ShadowRecord[]>([]);
  const [summary, setSummary] = useState(false);
  const ms = useRef(0);
  const startedAt = useRef(new Date().toISOString());

  useEffect(() => {
    void (async () => {
      const st = await getSettings();
      setSettings(st);
      const plan = await getTodayPlan();
      const f = await getFocus();
      setLines(await pickShadow(5, plan.patternId, f.prosody === 'final-rise'));
    })();
  }, []);

  const done = async (r: ShadowRecord | null, spokenMs = 0) => {
    const all = r ? [...recs, r] : recs;
    if (r) {
      await saveShadow(r);
      setRecs(all);
    }
    ms.current += spokenMs;
    if (index + 1 < lines.length) return setIndex(index + 1);
    if (all.length) {
      const pr = all.filter((x) => x.prosody);
      await putSession({
        id: `${sessionDay()}-${Date.now()}-S`,
        day: sessionDay(),
        kind: 'shadowing',
        startedAt: startedAt.current,
        endedAt: new Date().toISOString(),
        speakingMs: ms.current,
        newItems: [],
        reviewed: 0,
        recallCorrect: all.filter((x) => x.wordsOk > 0.85).length,
        recallTotal: all.length,
        rungUps: 0,
        scenarioSkipped: true,
        helpUsed: 0,
        reportLines: [
          `${all.length} cümle taklit ettin.`,
          pr.length ? `Tonlama sonu ${pr.filter((x) => x.prosody!.finalOk).length}/${pr.length} doğru.` : '',
        ].filter(Boolean),
      });
      void backupToCloud().catch(() => undefined);
    }
    sfx.finish();
    setSummary(true);
  };

  if (!settings || !lines.length) return null;

  if (summary) {
    const pr = recs.filter((x) => x.prosody).map((x) => x.prosody!);
    const avg = (f: (p: NonNullable<ShadowRecord['prosody']>) => number) => (pr.length ? pr.reduce((n, p) => n + f(p), 0) / pr.length : 0);
    return (
      <main className="session">
        <div className="hero">
          <Bird mood="happy" size={120} say="Sesin İngilizceye benziyor!" side="below" />
        </div>
        <div className="stats">
          <div className="stat mint">
            <Icon name="mic" size={24} />
            <span className="v">{recs.length}</span>
            <span className="k">cümle</span>
          </div>
          <div className="stat blue">
            <span className="v">{pr.length ? `${pr.filter((p) => p.finalOk).length}/${pr.length}` : '—'}</span>
            <span className="k">tonlama sonu doğru</span>
          </div>
          <div className="stat sun">
            <span className="v">{pr.length ? `${avg((p) => p.range).toFixed(1)}` : '—'}</span>
            <span className="k">ses aralığı (yarım ton; 6+ canlı)</span>
          </div>
        </div>
        <div className="footer">
          <button className="primary go" onClick={onExit}>
            Tamam
          </button>
        </div>
      </main>
    );
  }

  const line = lines[index];
  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <div className="progress">
          <div style={{ width: `${Math.round((index / lines.length) * 100)}%` }} />
        </div>
        <button className="chip skip" onClick={() => void done(null)} aria-label="Bu cümleyi geç">
          Geç ›
        </button>
      </div>
      <ShadowStep key={line.text} line={line} settings={settings} onDone={(r, m) => void done(r, m)} />
    </main>
  );
}
