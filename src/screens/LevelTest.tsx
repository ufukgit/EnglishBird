// Seviye testi: önce dinleme (6 metin), sonra konuşma (6 görev). İkisi de uyarlamalı:
// iyi gidince zorlaşır, zorlanınca kolaylaşır. Sonuç 15 basamaklı ölçekte (A1-1 … C1-3).
import { useEffect, useRef, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import TalkButton from '../components/TalkButton';
import { workerConfigured, backupToCloud } from '../lib/api';
import { getSettings, putSession, type Settings } from '../lib/db';
import { sessionDay } from '../lib/day';
import { saveListen, type ListeningItem, type ListenRecord } from '../lib/listening';
import {
  currentStep,
  finalSpeak,
  judgeSpeech,
  levelTests,
  listenScore,
  listeningDifficulty,
  MAX_STEP,
  nextListening,
  nextSpeakTask,
  saveLevelTest,
  seenListening,
  stepLabel,
  aimFor,
  estimateTheta,
  type Response,
  type LevelTest as LevelTestRecord,
  type SpeakJudgement,
  type SpeakTask,
} from '../lib/placement';
import { sfx } from '../lib/sfx';
import { speak, stopSpeaking, type HeardResult } from '../lib/voice';
import { ListenItemStep } from './Listen';
import { Coach, Continue } from './steps';

const N_LISTEN = 6;
const N_SPEAK = 6;

type Part = 'both' | 'listen' | 'speak';

// ---------------------------------------------------------------------------

function SpeakTaskStep({ task, settings, onDone }: { task: SpeakTask; settings: Settings; onDone: (h: HeardResult | null, j: SpeakJudgement) => void }) {
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [short, setShort] = useState(false);
  const [judging, setJudging] = useState(false);
  const [j, setJ] = useState<SpeakJudgement | null>(null);
  const [talking, setTalking] = useState(false);
  const extraMs = useRef(0);

  const ask = async () => {
    setTalking(true);
    await speak(task.q, { accent: settings.accent });
    setTalking(false);
  };
  useEffect(() => {
    void ask();
    return () => stopSpeaking();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onHeard = async (h: HeardResult) => {
    const words = h.transcript.trim().split(/\s+/).filter(Boolean).length;
    if (words < 3 && !short) {
      // Bir kez daha şans: belki mikrofon geç açıldı
      extraMs.current += h.durationMs;
      setShort(true);
      return;
    }
    const full = { ...h, durationMs: h.durationMs + extraMs.current };
    setHeard(full);
    setJudging(true);
    const r = await judgeSpeech(task, full.transcript, h.durationMs);
    setJudging(false);
    setJ(r);
    if (r.score >= 0.75) sfx.correct();
  };

  const good = (j?.score ?? 0) >= 0.6;
  return (
    <div className="step">
      <Coach mood={talking ? 'talk' : judging ? 'think' : j ? (good ? 'happy' : 'idle') : 'listen'} say={talking ? 'Dinle…' : judging ? 'Hmm…' : j ? (good ? 'Güzel!' : 'Tamam!') : short ? 'Biraz daha uzun anlat!' : 'Cevap ver!'} />
      <div className="card listen-card">
        {task.role && <span className="pill blue small">Canlandırma</span>}
        <p className="listen-title">{task.tr}</p>
        <button className="chip" disabled={talking} onClick={() => void ask()}>
          <Icon name="speaker" size={18} /> Soruyu dinle
        </button>
      </div>
      {!heard ? (
        <>
          <TalkButton mode="tap" label="Konuşmak için dokun" onResult={(h) => void onHeard(h)} disabled={talking} />
          <p className="muted small center">Birkaç cümleyle cevap ver. Bitince tekrar dokun.</p>
          <div className="row center">
            <button className="ghost" onClick={() => onDone(null, { estimate: null, score: 0, weak: ['task'], noteTr: '', ai: false })}>
              Bilmiyorum
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="card">
            <span className="you">Sen: {heard.transcript || '—'}</span>
            {j?.noteTr && <p className="muted small">{j.noteTr}</p>}
          </div>
          {j && <Continue good={good} onClick={() => onDone(heard, j)} />}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function StepBar({ value, prev }: { value: number; prev?: number }) {
  return (
    <div className="step-bar" aria-label={stepLabel(value)}>
      {Array.from({ length: MAX_STEP + 1 }, (_, i) => (
        <span key={i} className={`${i <= value ? 'on' : ''}${i % 3 === 0 ? ' band' : ''}${prev === i && prev !== value ? ' prev' : ''}`} />
      ))}
      <div className="step-bar-labels">
        {['A1', 'A2', 'B1', 'B2', 'C1'].map((b) => (
          <small key={b}>{b}</small>
        ))}
      </div>
    </div>
  );
}

function Change({ now, before }: { now: number; before?: number }) {
  if (before == null) return null;
  const d = now - before;
  if (d === 0) return <span className="muted small">Önceki testle aynı</span>;
  return (
    <span className={d > 0 ? 'good small' : 'bad small'}>
      {d > 0 ? '▲' : '▼'} {Math.abs(d)} basamak (önce {stepLabel(before)})
    </span>
  );
}

// ---------------------------------------------------------------------------

export default function LevelTest({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [phase, setPhase] = useState<'intro' | 'listen' | 'speak' | 'result'>('intro');
  const [part, setPart] = useState<Part>('both');
  const [hasAi, setHasAi] = useState(false);
  const [prev, setPrev] = useState<LevelTestRecord | null>(null);
  // dinleme
  const lTheta = useRef(0);
  const lStart = useRef(0);
  const lResp = useRef<Response[]>([]);
  const lUsed = useRef<string[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const [lItem, setLItem] = useState<ListeningItem | null>(null);
  const [lCount, setLCount] = useState(0);
  // konuşma
  const sTheta = useRef(0);
  const sStart = useRef(0);
  const sResp = useRef<Response[]>([]);
  const sUsed = useRef<string[]>([]);
  const estimates = useRef<number[]>([]);
  const weak = useRef<Record<string, number>>({});
  const speakMs = useRef(0);
  const [sTask, setSTask] = useState<SpeakTask | null>(null);
  const [sCount, setSCount] = useState(0);
  const [result, setResult] = useState<LevelTestRecord | null>(null);
  const startedAt = useRef(new Date().toISOString());

  useEffect(() => {
    void (async () => {
      const st = await getSettings();
      setSettings(st);
      setHasAi(await workerConfigured());
      setPrev((await levelTests()).at(-1) ?? null);
      seen.current = await seenListening();
      lTheta.current = lStart.current = currentStep(st, 'listen');
      sTheta.current = sStart.current = currentStep(st, 'speak');
    })();
    return () => stopSpeaking();
  }, []);

  const start = async (p: Part) => {
    setPart(p);
    startedAt.current = new Date().toISOString();
    if (p === 'speak') return beginSpeak();
    const first = await nextListening(aimFor(lTheta.current, 0, null), [], seen.current);
    setLItem(first);
    if (first) lUsed.current = [first.id];
    setPhase('listen');
  };

  const beginSpeak = () => {
    const t = nextSpeakTask(aimFor(sTheta.current, 0, null), []);
    setSTask(t);
    if (t) sUsed.current = [t.id];
    setPhase('speak');
  };

  const listenDone = async (r: ListenRecord | null) => {
    const score = r ? listenScore(r) : 0;
    if (lItem) {
      lResp.current.push({ d: listeningDifficulty(lItem), score });
      lTheta.current = estimateTheta(lStart.current, lResp.current);
      if (r) await saveListen(r);
    }
    const n = lCount + 1;
    setLCount(n);
    const next = n < N_LISTEN ? await nextListening(aimFor(lTheta.current, n, score), lUsed.current, seen.current) : null;
    if (next) {
      lUsed.current.push(next.id);
      setLItem(next);
      return;
    }
    if (part === 'both') beginSpeak();
    else void finish(n, 0);
  };

  const speakDone = (h: HeardResult | null, j: SpeakJudgement) => {
    if (!sTask) return;
    sResp.current.push({ d: sTask.d, score: j.score });
    sTheta.current = estimateTheta(sStart.current, sResp.current);
    if (j.estimate != null && h) estimates.current.push(j.estimate);
    for (const w of j.weak) weak.current[w] = (weak.current[w] ?? 0) + 1;
    speakMs.current += h?.durationMs ?? 0;
    const n = sCount + 1;
    setSCount(n);
    const next = n < N_SPEAK ? nextSpeakTask(aimFor(sTheta.current, n, j.score), sUsed.current) : null;
    if (next) {
      sUsed.current.push(next.id);
      setSTask(next);
      return;
    }
    void finish(lCount, n);
  };

  const finish = async (ln: number, sn: number) => {
    const rec: LevelTestRecord = {
      day: sessionDay(),
      at: new Date().toISOString(),
      listen: ln ? Math.round(lTheta.current) : undefined,
      speak: sn ? finalSpeak(sTheta.current, estimates.current) : undefined,
      ai: hasAi,
      weak: Object.entries(weak.current)
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k)
        .slice(0, 3),
    };
    await saveLevelTest(rec);
    await putSession({
      id: `${sessionDay()}-${Date.now()}-T`,
      day: sessionDay(),
      kind: 'leveltest',
      startedAt: startedAt.current,
      endedAt: new Date().toISOString(),
      speakingMs: speakMs.current,
      newItems: [],
      reviewed: 0,
      recallCorrect: 0,
      recallTotal: 0,
      rungUps: 0,
      scenarioSkipped: true,
      helpUsed: 0,
      reportLines: [
        'Seviye testi.',
        rec.speak != null ? `Konuşma: ${stepLabel(rec.speak)}` : '',
        rec.listen != null ? `Dinleme: ${stepLabel(rec.listen)}` : '',
      ].filter(Boolean),
    });
    void backupToCloud().catch(() => undefined);
    sfx.finish();
    setResult(rec);
    setPhase('result');
  };

  if (!settings) return null;

  if (phase === 'intro')
    return (
      <main className="session">
        <div className="topbar">
          <button className="ghost" onClick={onExit} aria-label="Çık">
            <Icon name="close" size={26} />
          </button>
        </div>
        <div className="hero">
          <Bird mood="idle" size={120} say="Seviyeni ölçelim!" side="below" />
        </div>
        <div className="stats two">
          <div className="stat blue">
            <Icon name="ear" size={26} />
            <span className="v">{N_LISTEN}</span>
            <span className="k">dinleme · ~6 dk</span>
          </div>
          <div className="stat mint">
            <Icon name="mic" size={26} />
            <span className="v">{N_SPEAK}</span>
            <span className="k">konuşma · ~6 dk</span>
          </div>
        </div>
        <p className="muted small center">İyi gidersen zorlaşır, zorlanırsan kolaylaşır. Bilmediğini geç, sorun değil.</p>
        {!hasAi && <p className="bad small center">Yapay zekâ bağlı değil: konuşma sonucu kaba tahmin olur.</p>}
        <div className="footer">
          <button className="primary go" onClick={() => void start('both')}>
            Başla
          </button>
          <div className="row center">
            <button className="chip" onClick={() => void start('listen')}>
              Sadece dinleme
            </button>
            <button className="chip" onClick={() => void start('speak')}>
              Sadece konuşma
            </button>
          </div>
        </div>
      </main>
    );

  if (phase === 'result' && result)
    return (
      <main className="session">
        <div className="hero">
          <Bird mood="happy" size={120} say="İşte seviyen!" side="below" />
        </div>
        {result.speak != null && (
          <div className="card level-card">
            <div className="level-head">
              <Icon name="mic" size={24} /> Konuşma <b className="level-big">{stepLabel(result.speak)}</b>
            </div>
            <StepBar value={result.speak} prev={prev?.speak} />
            <Change now={result.speak} before={prev?.speak} />
          </div>
        )}
        {result.listen != null && (
          <div className="card level-card">
            <div className="level-head">
              <Icon name="ear" size={24} /> Dinleme <b className="level-big">{stepLabel(result.listen)}</b>
            </div>
            <StepBar value={result.listen} prev={prev?.listen} />
            <Change now={result.listen} before={prev?.listen} />
          </div>
        )}
        <p className="muted small center">Görevler artık bu seviyeye göre seçilecek. Günlük sonuçlarına göre basamak kendiliğinden ayarlanır.</p>
        <div className="footer">
          <button className="primary go" onClick={onExit}>
            Tamam
          </button>
        </div>
      </main>
    );

  const total = part === 'both' ? N_LISTEN + N_SPEAK : part === 'listen' ? N_LISTEN : N_SPEAK;
  const doneN = lCount + sCount;
  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <div className="progress">
          <div style={{ width: `${Math.round((doneN / total) * 100)}%` }} />
        </div>
        <span className="pill small">
          <Icon name={phase === 'listen' ? 'ear' : 'mic'} size={16} /> {phase === 'listen' ? `${lCount + 1}/${N_LISTEN}` : `${sCount + 1}/${N_SPEAK}`}
        </span>
      </div>
      {phase === 'listen' && lItem && (
        <>
          {lCount === 0 && <p className="muted small center">🔇 Ses yoksa sessiz modu kapat</p>}
          <ListenItemStep key={lItem.id} item={lItem} settings={settings} test onDone={(r) => void listenDone(r)} />
          <div className="row center">
            <button className="ghost small" onClick={() => void listenDone(null)} aria-label="Bu dinlemeyi geç">
              Anlamadım, geç ›
            </button>
          </div>
        </>
      )}
      {phase === 'speak' && sTask && <SpeakTaskStep key={sTask.id} task={sTask} settings={settings} onDone={speakDone} />}
    </main>
  );
}
