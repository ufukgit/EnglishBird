// Yazarak cümle kurma: öğrendiğin kelime(ler)le cümle yaz, yapay zekâ değerlendirsin.
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { getWord } from '../lib/content';
import { judgeWriting, pick, wordDrills, type WriteJudgement } from '../lib/drills';
import { containsTarget, wordDiff } from '../lib/match';
import { sfx } from '../lib/sfx';
import { speak, type Accent } from '../lib/voice';
import { Coach, Continue, Feedback, type StepResult } from './steps';

export type WriteMode = 'free' | 'situation' | 'pair';

interface Props {
  id: string;
  id2?: string;
  mode: WriteMode;
  variant?: number;
  accent: Accent;
  onDone: (r: StepResult) => void;
}

/** Yazılan cümlede doğal halinde olup seninkinde olmayan kelimeleri vurgula */
function BetterLine({ mine, better }: { mine: string; better: string }) {
  return (
    <p className="diff">
      {wordDiff(mine, better).map((w, i) => (
        <span key={i} className={w.ok ? 'hit' : 'miss'}>
          {w.word}{' '}
        </span>
      ))}
    </p>
  );
}

export default function WriteStep({ id, id2, mode, variant = 0, accent, onDone }: Props) {
  const w = getWord(id)!;
  const w2 = id2 ? getWord(id2) : undefined;
  const targets = [w.text, ...(w2 ? [w2.text] : [])];
  const [situation, setSituation] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; j: WriteJudgement | null; local: boolean; text: string } | null>(null);
  const [tries, setTries] = useState(0);
  const [firstFail, setFirstFail] = useState<{ text: string; j: WriteJudgement | null } | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (mode !== 'situation') return;
    void wordDrills(id).then((d) => setSituation(pick(d.sayIt, variant + 1)?.tr ?? null));
  }, [id, mode, variant]);

  const task =
    mode === 'pair'
      ? `Write one natural sentence that uses both "${targets[0]}" and "${targets[1]}".`
      : mode === 'situation' && situation
        ? `Situation (Turkish): ${situation}. Write what you would say, using "${targets[0]}".`
        : `Write a natural sentence about your own life using "${targets[0]}".`;

  const check = async () => {
    const t = text.trim();
    if (t.split(/\s+/).length < 3) return;
    setChecking(true);
    const local = targets.every((x) => containsTarget(t, x).ok);
    const j = await judgeWriting(task, targets, t);
    const ok = j ? j.ok && j.usedTarget : local;
    setChecking(false);
    setResult({ ok, j, local, text: t });
    setTries((n) => n + 1);
    if (!ok && !firstFail) setFirstFail({ text: t, j });
    if (ok) sfx.correct();
    else sfx.wrong();
  };

  const retry = () => {
    setResult(null);
    setTimeout(() => ref.current?.focus(), 50);
  };

  const finish = () => {
    const ok = !!result?.ok;
    // İlk denemede yanlış yazıldıysa düzeltme tekrar kuyruğuna girsin
    const err = firstFail?.j && firstFail.j.better && firstFail.j.better.trim().toLowerCase() !== firstFail.text.trim().toLowerCase()
      ? { quote: firstFail.text, better: firstFail.j.better, whyTr: firstFail.j.whyTr, tag: firstFail.j.tag }
      : undefined;
    onDone({ correct: ok && tries === 1, helped: ok && tries > 1, writeError: err });
  };

  const say = mode === 'pair' ? 'İkisini birlikte kullan!' : mode === 'situation' ? 'Bu durumu yaz!' : 'Cümle yaz!';
  return (
    <div className="step">
      <Coach mood={!result ? 'think' : result.ok ? 'happy' : 'sad'} say={say} />
      <div className="word-chips">
        {[w, w2].filter(Boolean).map((x) => (
          <span key={x!.id} className="word-chip">
            <b>{x!.text}</b>
            <small>{x!.tr}</small>
          </span>
        ))}
      </div>
      {mode === 'situation' && situation && <p className="situation">{situation}</p>}
      {mode === 'free' && <p className="muted center">Kendi hayatından gerçek bir cümle yaz.</p>}

      {!result ? (
        <>
          <textarea
            ref={ref}
            className="write-box"
            rows={3}
            value={text}
            placeholder="İngilizce yaz…"
            autoCapitalize="sentences"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="footer">
            <button className="primary" disabled={checking || text.trim().split(/\s+/).length < 3} onClick={() => void check()}>
              {checking ? 'Kontrol ediliyor…' : 'Kontrol et'}
            </button>
          </div>
        </>
      ) : (
        <>
          <Feedback
            good={result.ok}
            title={result.ok ? (tries > 1 ? 'Düzelttin!' : 'Doğru ve doğal!') : !result.local ? 'Kelime eksik' : 'Biraz düzeltelim'}
          >
            <span className="you">Sen: {result.text}</span>
            {result.j?.mineTr && <span className="tr-line">🇹🇷 {result.j.mineTr}</span>}
          </Feedback>
          {result.j ? (
            <>
              {result.j.better && result.j.better.trim().toLowerCase() !== result.text.trim().toLowerCase() && (
                <div className="model-line">
                  <span className="label">Doğal hali</span>
                  <BetterLine mine={result.text} better={result.j.better} />
                  <button className="round small soft" aria-label="Dinle" onClick={() => void speak(result.j!.better, { accent })}>
                    <Icon name="speaker" size={22} />
                  </button>
                  {result.j.betterTr && <span className="tr-line">🇹🇷 {result.j.betterTr}</span>}
                </div>
              )}
              {result.j.whyTr && <p className="muted">{result.j.whyTr}</p>}
              {result.j.spelling.length > 0 && <p className="muted small">Yazım: {result.j.spelling.join(', ')}</p>}
            </>
          ) : (
            <div className="model-line">
              <span className="label">Örnek</span>
              <span>{w.examples[0]}</span>
            </div>
          )}
          <div className="footer">
            {!result.ok && tries < 2 && (
              <button className="secondary" onClick={retry}>
                Düzeltip tekrar yaz
              </button>
            )}
            <Continue good={result.ok} onClick={finish} />
          </div>
        </>
      )}
    </div>
  );
}
