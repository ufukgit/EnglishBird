// "Anlat bakalım": dinleme/sahne sonrası 30–60 sn anlatma; ana noktalar, takıldığın yer, düzeltmeler, doğal hali.
import { useEffect, useState } from 'react';
import Bird from './Bird';
import Icon from './Icon';
import TalkButton from './TalkButton';
import { evaluateRetell, longestPause, saveRetell, wordCount, type RetellResult, type SpeechFix } from '../lib/retell';
import type { Cefr } from '../lib/types';
import { speak, stopSpeaking, type Accent, type HeardResult } from '../lib/voice';

/** Düzeltme kartları: söylediğin → daha iyisi (dinlenebilir) + kısa açıklama */
export function FixList({ fixes, accent }: { fixes: SpeechFix[]; accent: Accent }) {
  return (
    <>
      {fixes.map((c, i) => (
        <div key={i} className="fix-card pop" style={{ animationDelay: `${i * 0.1}s` }}>
          <p className="was">{c.quote}</p>
          <p className="now">
            {c.better}{' '}
            <button className="link" aria-label="Dinle" onClick={() => void speak(c.better, { accent })}>
              <Icon name="speaker" size={18} />
            </button>
          </p>
          {c.whyTr && <p className="muted small">{c.whyTr}</p>}
        </div>
      ))}
    </>
  );
}

/** Doğal hali: dokununca okunur */
export function NaturalBox({ text, accent }: { text: string; accent: Accent }) {
  return (
    <button className="card natural-box" onClick={() => void speak(text, { accent })}>
      <span className="label">✨ Daha doğal</span>
      <span className="natural-text">{text}</span>
      <Icon name="speaker" size={18} />
    </button>
  );
}

interface Props {
  kind: 'listen' | 'clip';
  id: string;
  title: string;
  lines: string[];
  cefr: Cefr;
  accent: Accent;
  onClose: () => void;
}

export default function Retell({ kind, id, title, lines, cefr, accent, onClose }: Props) {
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [result, setResult] = useState<RetellResult | null>(null);
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState('');
  const [short, setShort] = useState(false);

  useEffect(() => () => stopSpeaking(), []);

  const got = async (h: HeardResult) => {
    if (wordCount(h.transcript) < 8) {
      setShort(true);
      return;
    }
    setShort(false);
    setHeard(h);
    setError('');
    try {
      const r = await evaluateRetell({ kind, title, lines, cefr, heard: h });
      setResult(r);
      setSaved(await saveRetell({ kind, id, heard: h, result: r }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const again = () => {
    setHeard(null);
    setResult(null);
    setError('');
  };

  if (!heard)
    return (
      <div className="step retell">
        <Bird mood="listen" size={80} say={short ? 'Biraz daha anlat 🙂' : 'Kendi cümlelerinle anlat'} />
        <p className="muted center small">Ne oldu, kim ne dedi? 30–60 saniye. Takılırsan da devam et.</p>
        <div className="retell-mic">
          <TalkButton mode="tap" onResult={(h) => void got(h)} label="Anlatmaya başla" />
        </div>
        <div className="footer">
          <button className="secondary" onClick={onClose}>
            Vazgeç
          </button>
        </div>
      </div>
    );

  if (!result)
    return (
      <div className="step retell">
        <Bird mood={error ? 'sad' : 'think'} size={80} say={error ? 'Değerlendiremedim' : 'Dinliyorum…'} />
        <p className="interim">{heard.transcript}</p>
        {error && (
          <>
            <p className="bad small center">{error}</p>
            <div className="footer">
              <button className="secondary" onClick={onClose}>
                Kapat
              </button>
              <button className="primary" onClick={() => void got(heard)}>
                Tekrar dene
              </button>
            </div>
          </>
        )}
      </div>
    );

  const covered = result.points.filter((p) => p.covered).length;
  const pause = longestPause(heard);
  return (
    <div className="step retell">
      <Bird mood={covered >= result.points.length - 1 ? 'happy' : 'idle'} size={72} say={result.points.length ? `${covered}/${result.points.length} nokta` : 'Bitti!'} />
      {result.points.length > 0 && (
        <div className="card retell-points">
          {result.points.map((p, i) => (
            <p key={i} className={p.covered ? 'good' : 'bad'}>
              {p.covered ? '✓' : '✗'} <span>{p.tr}</span>
            </p>
          ))}
        </div>
      )}
      {(result.stuckTr || pause) && (
        <p className="stuck-line">
          ⏸ {result.stuckTr || `“${pause!.before}” sonrası ${pause!.sec} sn durdun.`}
        </p>
      )}
      <FixList fixes={result.corrections} accent={accent} />
      {result.natural && <NaturalBox text={result.natural} accent={accent} />}
      {saved > 0 && <p className="muted small center">{saved} düzeltme tekrar kartlarına eklendi.</p>}
      <div className="footer">
        <button className="secondary" onClick={again}>
          Tekrar anlat
        </button>
        <button className="primary" onClick={onClose}>
          Tamam
        </button>
      </div>
    </div>
  );
}
