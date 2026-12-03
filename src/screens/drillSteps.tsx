// Yeni alıştırma türleri (planlama dokümanı: "Aynı kelime her gün farklı bir yönden gelir").
// Kelime: Hangisi doğal?, Eşdizim, Hata avı, Kendi hayatından cümle, Söylemeden anlat.
// Kalıp: Dinle-tekrar et, Durumda kur (değerlendirmeli), Diyalog boşluğu, Türkçeden çevir, Hata avı.
import { useEffect, useMemo, useState } from 'react';
import TalkButton from '../components/TalkButton';
import { PronunciationBox, SentenceCheck } from '../components/SpeechCheck';
import Character from '../components/Character';
import Icon from '../components/Icon';
import { getPattern, getWord } from '../lib/content';
import { guessWord, judge, patternDrills, pick, type ErrorHunt, type Judgement, type PatternDrills } from '../lib/drills';
import { containsTarget, normalize } from '../lib/match';
import { shuffle } from '../lib/day';
import { sfx } from '../lib/sfx';
import { speak, stopSpeaking, type Accent, type HeardResult } from '../lib/voice';
import { Coach, Continue, Diff, Feedback, otherAccent, useWordDrills, type StepResult } from './steps';

interface Common {
  micMode: 'hold' | 'tap';
  accent: Accent;
  onDone: (r: StepResult) => void;
}

const Loading = () => <Coach mood="think" say="…" />;

/** Bu öğe için malzeme yoksa adımı atla (render sırasında değil, efektte) */
function Skip({ onDone }: { onDone: (r: StepResult) => void }) {
  useEffect(() => {
    onDone({ skipped: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SpeakBtn({ text, accent, small = true }: { text: string; accent: Accent; small?: boolean }) {
  return (
    <button className={`round ${small ? 'small ' : ''}soft`} aria-label="Dinle" onClick={() => void speak(text, { accent })}>
      <Icon name="speaker" size={small ? 22 : 30} />
    </button>
  );
}

/** Yapay zekâ değerlendirmesi kutusu */
function JudgeBox({ j, model, accent }: { j: Judgement | null | 'loading'; model?: string; accent: Accent }) {
  if (j === 'loading') return <p className="muted center">Değerlendiriyorum…</p>;
  const better = j && j !== null ? j.better : model;
  return (
    <>
      {j && <p className="muted small">{j.whyTr}</p>}
      {better && (
        <div className="model-line">
          <span className="label">{j ? 'Doğal hali' : 'Örnek'}</span>
          <span>{better}</span>
          <SpeakBtn text={better} accent={accent} />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Hangisi doğal?

export function NaturalStep({ id, variant = 0, accent, onDone }: { id: string; variant?: number } & Common) {
  const d = useWordDrills(id);
  const pair = d ? pick(d.natural, variant) : undefined;
  const opts = useMemo(() => (pair ? shuffle([pair.good, pair.bad]) : []), [pair]);
  const [picked, setPicked] = useState<string | null>(null);
  if (!d) return <Loading />;
  if (!pair) return <Skip onDone={onDone} />;
  const ok = picked === pair.good;
  return (
    <div className="step">
      <Coach mood={!picked ? 'think' : ok ? 'happy' : 'sad'} say="Hangisi doğal?" />
      <div className="options">
        {opts.map((o, i) => (
          <div key={o} className="opt-row">
            <SpeakBtn text={o} accent={i === 0 ? accent : otherAccent(accent)} />
            <button
              className={picked ? (o === pair.good ? 'opt right' : o === picked ? 'opt wrong' : 'opt') : 'opt'}
              disabled={!!picked}
              onClick={() => {
                setPicked(o);
                if (o === pair.good) sfx.correct();
                else sfx.wrong();
              }}
            >
              {o}
            </button>
          </div>
        ))}
      </div>
      {picked && <p className="muted pop">{pair.whyTr}</p>}
      {picked && <Continue good={ok} onClick={() => onDone({ correct: ok })} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Eşdizim: hangi kelimeyle birlikte kullanılır?

export function CollocationStep({ id, variant = 0, accent, onDone }: { id: string; variant?: number } & Common) {
  const d = useWordDrills(id);
  const c = d ? pick(d.collocation, variant) : undefined;
  const opts = useMemo(() => (c ? shuffle(c.options) : []), [c]);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    if (picked && c) void speak(c.prompt.replace('___', c.answer), { accent });
  }, [picked, c, accent]);
  if (!d) return <Loading />;
  if (!c) return <Skip onDone={onDone} />;
  const ok = picked === c.answer;
  return (
    <div className="step">
      <Coach mood={!picked ? 'think' : ok ? 'happy' : 'sad'} say="Hangisi uyar?" />
      <p className="situation en">{picked ? c.prompt.replace('___', c.answer) : c.prompt.replace('___', '_____')}</p>
      <div className="options grid3">
        {opts.map((o) => (
          <button
            key={o}
            className={picked ? (o === c.answer ? 'opt right' : o === picked ? 'opt wrong' : 'opt') : 'opt'}
            disabled={!!picked}
            onClick={() => {
              setPicked(o);
              if (o === c.answer) sfx.correct();
              else sfx.wrong();
            }}
          >
            {o}
          </button>
        ))}
      </div>
      {picked && c.whyTr && <p className="muted pop">{c.whyTr}</p>}
      {picked && <Continue good={ok} onClick={() => onDone({ correct: ok })} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hata avı: yanlış cümleyi duy, düzeltip söyle (kelime ve kalıp için ortak)

/** Doğru cümlede olup yanlışta olmayan kelimeler = düzeltmenin kendisi */
function fixTokens(wrong: string, right: string) {
  const w = normalize(wrong);
  const out: string[] = [];
  for (const t of normalize(right)) {
    const i = w.indexOf(t);
    if (i === -1) out.push(t);
    else w.splice(i, 1);
  }
  return out;
}

export function ErrorHuntStep({ item, micMode, accent, onDone }: { item: ErrorHunt } & Common) {
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const fixes = useMemo(() => fixTokens(item.wrong, item.right), [item]);
  const ok = heard ? (fixes.length ? containsTarget(heard.transcript, fixes.join(' ')).ok : containsTarget(heard.transcript, item.right).ok) : false;
  useEffect(() => {
    void speak(item.wrong, { accent: otherAccent(accent) });
    return () => stopSpeaking();
  }, [item, accent]);
  useEffect(() => {
    if (heard) void speak(item.right, { accent });
  }, [heard, item.right, accent]);
  return (
    <div className="step">
      <Coach mood={!heard ? 'think' : ok ? 'happy' : 'sad'} say="Hatayı bul, düzelt!" />
      <div className="fix-card">
        <p className="was" style={{ textDecoration: heard ? 'line-through' : 'none' }}>
          {item.wrong}
        </p>
        {heard && <p className="now">{item.right}</p>}
        {heard && <p className="muted small">{item.whyTr}</p>}
      </div>
      {!heard ? (
        <TalkButton mode={micMode} onResult={setHeard} label="Doğrusunu söyle" />
      ) : (
        <>
          <Feedback good={ok} title={ok ? 'Düzelttin!' : 'Tam değil'}>
            <span className="you">Sen: {heard.transcript}</span>
            <Diff heard={heard.transcript} model={item.right} />
          </Feedback>
          <SentenceCheck heard={heard.transcript} model={item.right} />
          <PronunciationBox audio={heard.audio} target={item.right} accent={accent} />
          <Continue good={ok} onClick={() => onDone({ correct: ok, speakingMs: heard.durationMs })} />
        </>
      )}
    </div>
  );
}

export function WordErrorHuntStep(props: { id: string; variant?: number } & Common) {
  const d = useWordDrills(props.id);
  if (!d) return <Loading />;
  const item = pick(d.errorHunt, props.variant ?? 0);
  if (!item) return <Skip onDone={props.onDone} />;
  return <ErrorHuntStep item={item} {...props} />;
}

// ---------------------------------------------------------------------------
// Kendi hayatından cümle: yapay zekâ değerlendirir

export function OwnLifeStep({ id, micMode, accent, onDone }: { id: string } & Common) {
  const w = getWord(id)!;
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [j, setJ] = useState<Judgement | null | 'loading'>(null);
  const local = heard ? containsTarget(heard.transcript, w.text).ok : false;
  const onHeard = async (h: HeardResult) => {
    setHeard(h);
    setJ('loading');
    const r = await judge(`Make a true sentence about your own life using "${w.text}".`, w.text, h.transcript);
    setJ(r);
    if (r ? r.ok && r.usedTarget : local) sfx.correct();
    else sfx.wrong();
  };
  const ok = j && j !== 'loading' ? j.ok && j.usedTarget : local;
  return (
    <div className="step">
      <Coach mood={!heard ? 'think' : j === 'loading' ? 'think' : ok ? 'happy' : 'sad'} say="Kendi hayatından!" />
      <div className="card pop" style={{ textAlign: 'center' }}>
        <p className="item-big">{w.text}</p>
        <p className="tr">{w.tr}</p>
      </div>
      <p className="muted center">Bu kelimeyle kendi hayatından gerçek bir cümle kur.</p>
      {!heard ? (
        <TalkButton mode={micMode} onResult={(h) => void onHeard(h)} />
      ) : (
        <>
          {j !== 'loading' && (
            <Feedback good={!!ok} title={ok ? 'Güzel cümle!' : 'Biraz düzeltelim'}>
              <span className="you">Sen: {heard.transcript}</span>
            </Feedback>
          )}
          <JudgeBox j={j} accent={accent} />
          {j !== 'loading' && <PronunciationBox audio={heard.audio} target={heard.transcript} accent={accent} />}
          {j !== 'loading' && <Continue good={!!ok} onClick={() => onDone({ correct: !!ok, speakingMs: heard.durationMs })} />}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Söylemeden anlat: kelimeyi kullanmadan anlat, kuş tahmin etsin

export function ExplainStep({ id, micMode, onDone }: { id: string } & Common) {
  const w = getWord(id)!;
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [guesses, setGuesses] = useState<string[] | null | 'loading'>(null);
  const saidIt = heard ? containsTarget(heard.transcript, w.text).ok : false;
  const onHeard = async (h: HeardResult) => {
    setHeard(h);
    if (containsTarget(h.transcript, w.text).ok) {
      sfx.wrong();
      return;
    }
    setGuesses('loading');
    const g = await guessWord(h.transcript);
    setGuesses(g);
    const hit = (g ?? []).some((x) => containsTarget(x, w.text).ok || containsTarget(w.text, x).ok);
    if (hit) sfx.correct();
    else sfx.wrong();
  };
  const hit = Array.isArray(guesses) && guesses.some((x) => containsTarget(x, w.text).ok || containsTarget(w.text, x).ok);
  return (
    <div className="step">
      <Coach mood={!heard ? 'think' : guesses === 'loading' ? 'think' : hit ? 'happy' : 'sad'} say="Söylemeden anlat!" />
      <div className="card pop" style={{ textAlign: 'center' }}>
        <p className="item-big">{w.text}</p>
        <p className="tr">{w.tr}</p>
      </div>
      <p className="muted center">Bu kelimeyi söylemeden İngilizce anlat. Kuş tahmin edecek.</p>
      {!heard ? (
        <TalkButton mode={micMode} onResult={(h) => void onHeard(h)} />
      ) : saidIt ? (
        <>
          <Feedback good={false} title="Kelimeyi söyledin!">
            <span className="you">Sen: {heard.transcript}</span>
          </Feedback>
          <button className="secondary" onClick={() => setHeard(null)}>
            Tekrar dene
          </button>
          <Continue onClick={() => onDone({ correct: false, speakingMs: heard.durationMs })} />
        </>
      ) : guesses === 'loading' ? (
        <p className="muted center">Kuş düşünüyor…</p>
      ) : (
        <>
          <Feedback good={hit} title={hit ? `Kuş bildi: ${w.text}!` : `Kuşun tahmini: ${(guesses ?? ['?'])[0]}`}>
            <span className="you">Sen: {heard.transcript}</span>
          </Feedback>
          <Continue good={hit} onClick={() => onDone({ correct: hit, speakingMs: heard.durationMs })} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Kalıp alıştırmaları

export function usePatternDrills(id: string) {
  const [d, setD] = useState<PatternDrills | null>(null);
  useEffect(() => {
    let live = true;
    void patternDrills(id).then((x) => live && setD(x));
    return () => {
      live = false;
    };
  }, [id]);
  return d;
}

const formsOf = (patternId: string) => {
  const p = getPattern(patternId)!;
  return [p.text, ...p.variations];
};
const usesPattern = (patternId: string, s: string) => formsOf(patternId).some((f) => containsTarget(s, f).ok);

/** Dinle ve tekrar et: 3 varyasyonu sırayla */
export function PatternShadowStep({ patternId, micMode, accent, onDone }: { patternId: string } & Common) {
  const p = getPattern(patternId)!;
  const lines = p.variations.map((v) => v.replace(/…/g, ' ').replace(/\s+/g, ' ').trim());
  const [i, setI] = useState(0);
  const [results, setResults] = useState<boolean[]>([]);
  const [audios, setAudios] = useState<(Blob | undefined)[]>([]);
  const [ms, setMs] = useState(0);
  const done = i >= lines.length;
  useEffect(() => {
    if (!done) void speak(lines[i], { accent });
    return () => stopSpeaking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);
  return (
    <div className="step">
      <Coach mood={done ? 'happy' : 'listen'} say="Dinle ve tekrar et!" />
      <div className="options">
        {lines.map((l, k) => (
          <div key={l} className={`opt-row${k === i ? ' current' : ''}`}>
            <SpeakBtn text={l} accent={accent} />
            <span className={`opt static${results[k] === true ? ' right' : results[k] === false ? ' wrong' : ''}`}>{p.variations[k]}</span>
          </div>
        ))}
      </div>
      {i > 0 && <PronunciationBox key={i} audio={audios[i - 1]} target={lines[i - 1]} accent={accent} compact />}
      {!done ? (
        <TalkButton
          mode={micMode}
          label="Tekrar et"
          onResult={(h) => {
            const ok = containsTarget(h.transcript, lines[i]).ok;
            if (ok) sfx.correct();
            else sfx.wrong();
            setResults((r) => [...r, ok]);
            setAudios((a) => [...a, h.audio]);
            setMs((m) => m + h.durationMs);
            setI(i + 1);
          }}
        />
      ) : (
        <Continue good={results.every(Boolean)} onClick={() => onDone({ correct: results.filter(Boolean).length >= 2, speakingMs: ms })} />
      )}
    </div>
  );
}

/** Kalıpla söyleme görevi: durum / diyalog / çeviri. Yapay zekâ değerlendirir, örnek cevap gösterilir. */
function PatternSpeakTask({
  patternId,
  coach,
  prompt,
  model,
  task,
  micMode,
  accent,
  onDone,
  extra,
}: {
  patternId: string;
  coach: string;
  prompt: React.ReactNode;
  model: string;
  task: string;
  extra?: React.ReactNode;
} & Common) {
  const p = getPattern(patternId)!;
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const [j, setJ] = useState<Judgement | null | 'loading'>(null);
  const local = heard ? usesPattern(patternId, heard.transcript) : false;
  const onHeard = async (h: HeardResult) => {
    const used = usesPattern(patternId, h.transcript);
    const minLen = Math.min(...formsOf(patternId).map((f) => normalize(f).length));
    if (used && normalize(h.transcript).length < minLen + 2) {
      setIncomplete(true);
      return;
    }
    setIncomplete(false);
    setHeard(h);
    setJ('loading');
    const r = await judge(task, p.text, h.transcript);
    setJ(r);
    if (r ? r.ok && r.usedTarget : used) sfx.correct();
    else sfx.wrong();
  };
  const ok = j && j !== 'loading' ? j.ok && j.usedTarget : local;
  return (
    <div className="step">
      <Coach mood={!heard ? 'think' : j === 'loading' ? 'think' : ok ? 'happy' : 'sad'} say={incomplete ? 'Cümleyi tamamla!' : coach} />
      {extra}
      {prompt}
      <div className="row center">
        <span className="pill">{p.text}</span>
      </div>
      {incomplete && !heard && <p className="hint pop">Kalıp doğru 👍 Şimdi devamını da söyle.</p>}
      {!heard ? (
        <TalkButton mode={micMode} onResult={(h) => void onHeard(h)} />
      ) : (
        <>
          {j !== 'loading' && (
            <Feedback good={!!ok} title={ok ? 'Kalıbı doğru kullandın!' : local ? 'Kalıp var, cümle düzelmeli' : 'Kalıp duyulmadı'}>
              <span className="you">Sen: {heard.transcript}</span>
            </Feedback>
          )}
          <JudgeBox j={j} model={model} accent={accent} />
          {j !== 'loading' && <PronunciationBox audio={heard.audio} target={heard.transcript} accent={accent} />}
          {j !== 'loading' && j && model && j.better !== model && (
            <div className="model-line">
              <span className="label">Örnek</span>
              <span>{model}</span>
              <SpeakBtn text={model} accent={accent} />
            </div>
          )}
          {j !== 'loading' && <Continue good={!!ok} onClick={() => onDone({ correct: !!ok, speakingMs: heard.durationMs })} />}
        </>
      )}
    </div>
  );
}

export function PatternSituationStep(props: { patternId: string; variant?: number } & Common) {
  const d = usePatternDrills(props.patternId);
  if (!d) return <Loading />;
  const s = pick(d.situations, props.variant ?? 0)!;
  return (
    <PatternSpeakTask
      {...props}
      coach="Kalıpla söyle!"
      prompt={<p className="situation">{s.tr}</p>}
      model={s.model}
      task={`Situation (Turkish): ${s.tr}. Say a natural sentence for this situation using the pattern.`}
    />
  );
}

export function PatternTranslateStep(props: { patternId: string; variant?: number } & Common) {
  const d = usePatternDrills(props.patternId);
  if (!d) return <Loading />;
  const t = pick(d.translate, props.variant ?? 0);
  if (!t) return <PatternSituationStep {...props} variant={(props.variant ?? 0) + 1} />;
  return (
    <PatternSpeakTask
      {...props}
      coach="İngilizce söyle!"
      prompt={<p className="situation">“{t.tr}”</p>}
      model={t.en}
      task={`Translate this Turkish sentence into natural English using the pattern: "${t.tr}"`}
    />
  );
}

export function PatternGapStep(props: { patternId: string; variant?: number } & Common) {
  const d = usePatternDrills(props.patternId);
  const g = d ? pick(d.gap, props.variant ?? 0) : undefined;
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    if (!g) return;
    void (async () => {
      setTalking(true);
      await speak(g.a, { accent: otherAccent(props.accent) });
      setTalking(false);
    })();
    return () => stopSpeaking();
  }, [g, props.accent]);
  if (!d) return <Loading />;
  if (!g) return <PatternSituationStep {...props} />;
  return (
    <PatternSpeakTask
      {...props}
      coach="Cevap ver!"
      extra={
        <div className="scene-line a">
          <Character seed={`${props.patternId}-gap`} talking={talking} size={56} />
          <div className="bubble">{g.a}</div>
        </div>
      }
      prompt={null}
      model={g.b}
      task={`Reply naturally to this line using the pattern: "${g.a}"`}
    />
  );
}

export function PatternErrorHuntStep(props: { patternId: string; variant?: number } & Common) {
  const d = usePatternDrills(props.patternId);
  if (!d) return <Loading />;
  const item = pick(d.errorHunt, props.variant ?? 0)!;
  return <ErrorHuntStep item={item} {...props} />;
}

