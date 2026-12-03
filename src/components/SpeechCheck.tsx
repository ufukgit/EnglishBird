// Söylediğinin ayrıntılı geri bildirimi: eksik/fazla kelimeler (anında) ve telaffuz (Gemini, birkaç saniye).
import { useEffect, useState } from 'react';
import Icon from './Icon';
import { checkPronunciation, diffSentence, type PronResult } from '../lib/pronounce';
import { speak, type Accent } from '../lib/voice';

/** Örnek cümleye göre eksik ve fazla kelimeler */
export function SentenceCheck({ heard, model }: { heard: string; model: string }) {
  if (!heard.trim() || !model.trim()) return null;
  const d = diffSentence(heard, model);
  if (!d.missing.length && !d.extra.length) return null;
  return (
    <div className="sent-check pop">
      {d.missing.length > 0 && (
        <p>
          <span className="lbl">Eksik</span>
          {d.missing.map((w, i) => (
            <span key={i} className="tok miss">
              {w}
            </span>
          ))}
        </p>
      )}
      {d.extra.length > 0 && (
        <p>
          <span className="lbl">Fazla / farklı</span>
          {d.extra.map((w, i) => (
            <span key={i} className="tok extra">
              {w}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** Eksik kelime var mı (sonucu "Neredeyse" yapmak için) */
export function hasMissing(heard: string, model: string) {
  return !!heard.trim() && diffSentence(heard, model).missing.length > 0;
}

/** Telaffuz kutusu: kayıt geldikten sonra arka planda değerlendirilir */
export function PronunciationBox({ audio, target, accent, compact }: { audio?: Blob; target: string; accent: Accent; compact?: boolean }) {
  const [r, setR] = useState<PronResult | null | 'loading'>(audio ? 'loading' : null);
  useEffect(() => {
    let live = true;
    if (!audio) return;
    setR('loading');
    void checkPronunciation(audio, target).then((x) => live && setR(x));
    return () => {
      live = false;
    };
  }, [audio, target]);

  if (!r) return null;
  if (r === 'loading') return <p className="muted small center pron-loading">🎧 Telaffuzun inceleniyor…</p>;
  if (!r.problems.length)
    return (
      <div className="pron ok pop">
        <b>🎧 Telaffuz {r.score ? `${r.score}/100` : ''}</b> {r.summaryTr || 'Anlaşılır ve doğru.'}
      </div>
    );
  return (
    <div className="pron pop">
      <p className="pron-head">
        <b>🎧 Telaffuz {r.score ? `${r.score}/100` : ''}</b>
        {!compact && r.summaryTr && <span className="muted small"> {r.summaryTr}</span>}
      </p>
      {r.problems.slice(0, compact ? 2 : 4).map((p, i) => (
        <div key={i} className="pron-item">
          <div className="pron-word">
            <b>{p.word}</b>
            <button className="round small soft" aria-label="Yavaş dinle" onClick={() => void speak(p.word, { accent, rate: 0.6 })}>
              <Icon name="speaker" size={18} />
            </button>
          </div>
          <p>
            <span className="said">sen: {p.heard}</span> → <span className="right">doğrusu: {p.correct}</span> <span className="muted small">{p.ipa}</span>
          </p>
          {!compact && p.tipTr && <p className="muted small">{p.tipTr}</p>}
        </div>
      ))}
    </div>
  );
}
