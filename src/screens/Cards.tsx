// Kartlar: çevrilebilir kelime ve kalıp kartları. Dokun → çevir; 🔊 dinle, 🐢 yavaş, "Örnek" ile cümlede gör.
// Deste ders, sahne, dinleme ve sohbetlerden kendiliğinden büyür (lib/deck).
import { useEffect, useRef, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import TalkButton from '../components/TalkButton';
import { workerConfigured } from '../lib/api';
import { getSettings } from '../lib/db';
import {
  counts,
  getDeck,
  grade,
  patternOf,
  practiceCards,
  saveTranslations,
  SOURCE_ICON,
  SOURCE_TR,
  syncDeck,
  todaysCards,
  untranslated,
  type CardKind,
  type CardSource,
  type Deck,
  type DeckCard,
} from '../lib/deck';
import { loadListening } from '../lib/listening';
import { chatJson } from '../lib/llm';
import { containsTarget } from '../lib/match';
import { speak, stopSpeaking, type Accent, type HeardResult } from '../lib/voice';

type Filter = CardKind | 'all';
const say = (t: string) => t.replace(/…|\.\.\./g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** Türkçesi olmayan kelimeleri (dinleme metinlerinden) yapay zekâyla çevirir; arka planda, en fazla 2 tur. */
async function translateMissing(deck: Deck): Promise<number> {
  let total = 0;
  for (let round = 0; round < 2; round++) {
    const list = untranslated(round ? await getDeck() : deck, 40);
    if (!list.length) break;
    const prompt = `Give short Turkish meanings (1–4 words, as used in everyday English) for these English words/phrases. Example sentences are given for context.
${list.map((c) => `- ${c.en}${c.ex ? `  (in: "${c.ex.slice(0, 90)}")` : ''}`).join('\n')}
Return ONLY JSON: {"<english exactly as given>": "<turkish>"}`;
    const r = await chatJson<Record<string, string>>([{ role: 'user', content: prompt }], 'content', 1500);
    const n = await saveTranslations(r);
    total += n;
    if (!n) break;
  }
  return total;
}

export default function Cards({ onExit }: { onExit: () => void }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [accent, setAccent] = useState<Accent>('en-US');
  const [filter, setFilter] = useState<Filter>('all');
  const [reverse, setReverse] = useState(false); // önde Türkçe
  const [voice, setVoice] = useState(false); // Türkçeyi gör, İngilizcesini söyle
  const [micMode, setMicMode] = useState<'hold' | 'tap'>('hold');
  const [queue, setQueue] = useState<DeckCard[] | null>(null);
  const [practice, setPractice] = useState(false);
  const [i, setI] = useState(0);
  const [score, setScore] = useState({ ok: 0, again: 0 });

  const refresh = async () => setDeck(await getDeck());

  useEffect(() => {
    void (async () => {
      const st = await getSettings();
      setAccent(st.accent);
      setMicMode(st.micMode);
      setReverse(localStorage.getItem('eb-cards-reverse') === '1');
      setVoice(localStorage.getItem('eb-cards-voice') === '1');
      // Önce eldekiyle aç; dinleme kataloğuyla eşitleme ve çeviri arkadan
      setDeck(await syncDeck());
      const d = await syncDeck({ listening: await loadListening().catch(() => undefined) });
      setDeck(d);
      if (untranslated(d, 1).length && (await workerConfigured())) {
        const n = await translateMissing(d).catch(() => 0);
        if (n) await refresh();
      }
    })();
    return () => stopSpeaking();
  }, []);

  if (!deck) return <Bird mood="think" size={100} />;
  const c = counts(deck);

  const begin = (prac: boolean) => {
    const q = prac ? practiceCards(deck, filter) : todaysCards(deck, filter);
    setPractice(prac);
    setQueue(q);
    setI(0);
    setScore({ ok: 0, again: 0 });
  };

  // ---- Çalışma
  if (queue) {
    const card = queue[i];
    if (!card)
      return (
        <main className="session cards-screen">
          <Top onExit={onExit} />
          <div className="step cards-done">
            <Bird mood="happy" size={110} say={queue.length ? 'Bitti!' : 'Bugünlük kart yok'} />
            {queue.length > 0 && (
              <div className="cards-score">
                <span className="good">✓ {score.ok}</span>
                <span className="bad">✗ {score.again}</span>
              </div>
            )}
            <div className="footer">
              {c.total - c.fresh > 0 && (
                <button className="secondary" onClick={() => begin(true)}>
                  Serbest çalış
                </button>
              )}
              <button
                className="primary"
                onClick={async () => {
                  setQueue(null);
                  await refresh();
                }}
              >
                Tamam
              </button>
            </div>
          </div>
        </main>
      );
    const answer = async (known: boolean) => {
      stopSpeaking();
      await grade(card.key, known, practice);
      setScore((s) => (known ? { ...s, ok: s.ok + 1 } : { ...s, again: s.again + 1 }));
      // Bilinemeyen kart turun sonunda bir kez daha gelir
      if (!known && queue.filter((x) => x.key === card.key).length < 2) setQueue([...queue, card]);
      setI(i + 1);
    };
    return (
      <main className="session cards-screen">
        <Top onExit={onExit}>
          <div className="progress">
            <div style={{ width: `${(i / queue.length) * 100}%` }} />
          </div>
        </Top>
        <FlipCard
          key={`${card.key}-${i}`}
          card={card}
          accent={accent}
          reverse={reverse || voice}
          voice={voice ? micMode : null}
          onAnswer={(k) => void answer(k)}
        />
      </main>
    );
  }

  // ---- Deste
  const today = todaysCards(deck, filter).length;
  const bySource = (Object.keys(SOURCE_ICON) as CardSource[])
    .map((s) => [s, Object.values(deck.cards).filter((x) => x.src === s && x.tr).length] as const)
    .filter(([, n]) => n > 0);
  return (
    <main className="session cards-screen">
      <Top onExit={onExit} />
      <div className="step cards-home">
        <div className="deck-stack" aria-hidden="true">
          <span />
          <span />
          <span className="top">
            <b>{today}</b>
            <small>bugün</small>
          </span>
        </div>
        <p className="muted center small">
          {c.total} kart · {c.learned} öğrenildi{c.addedToday ? ` · bugün +${c.addedToday}` : ''}
        </p>

        <div className="segmented">
          {(
            [
              ['all', 'Hepsi'],
              ['word', `Kelime ${c.words}`],
              ['pattern', `Kalıp ${c.patterns}`],
            ] as [Filter, string][]
          ).map(([f, t]) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t}
            </button>
          ))}
        </div>

        <div className="row center dir-row">
          <button
            className="chip dir-chip"
            aria-pressed={reverse || voice}
            disabled={voice}
            onClick={() => {
              setReverse(!reverse);
              remember('eb-cards-reverse', !reverse);
            }}
          >
            {reverse || voice ? '🇹🇷 → 🇬🇧' : '🇬🇧 → 🇹🇷'}
          </button>
          <button
            className="chip voice-chip"
            aria-pressed={voice}
            aria-label="Sesli: İngilizcesini söyle"
            onClick={() => {
              setVoice(!voice);
              remember('eb-cards-voice', !voice);
            }}
          >
            🎤 Sesli
          </button>
        </div>

        <div className="source-row">
          {bySource.map(([s, n]) => (
            <span key={s} className="source-chip" title={SOURCE_TR[s]}>
              {SOURCE_ICON[s]} {n}
            </span>
          ))}
        </div>

        <div className="footer">
          {today === 0 && c.total - c.fresh > 0 && (
            <button className="secondary" onClick={() => begin(true)}>
              Serbest çalış
            </button>
          )}
          <button className="primary go" disabled={today === 0} onClick={() => begin(false)}>
            {today ? 'Başla' : 'Bugünlük bitti'}
          </button>
        </div>
      </div>
    </main>
  );
}

function remember(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* yok */
  }
}

function Top({ onExit, children }: { onExit: () => void; children?: React.ReactNode }) {
  return (
    <div className="topbar">
      <button className="ghost" onClick={onExit} aria-label="Çık">
        <Icon name="close" size={26} />
      </button>
      {children ?? <span className="free-title">Kartlar</span>}
    </div>
  );
}

/** Örnek cümlede kartın geçtiği yeri vurgular (kalıplarda ilk parça) */
function Highlight({ text, term }: { text: string; term: string }) {
  const first = say(term.split(/…|\.\.\./)[0]).trim();
  const at = first ? text.toLowerCase().replace(/[’]/g, "'").indexOf(first.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + first.length)}</mark>
      {text.slice(at + first.length)}
    </>
  );
}

function FlipCard({
  card,
  accent,
  reverse,
  voice,
  onAnswer,
}: {
  card: DeckCard;
  accent: Accent;
  reverse: boolean;
  voice: 'hold' | 'tap' | null; // sesli mod: Türkçeyi gör, İngilizcesini söyle
  onAnswer: (known: boolean) => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);
  const [example, setExample] = useState(false);
  const [dx, setDx] = useState(0);
  const start = useRef<number | null>(null);

  const listen = (rate = 1) => void speak(say(card.en), { accent, rate });
  // İngilizce öndeyse kart açılınca kendiliğinden bir kez okunur
  useEffect(() => {
    if (!reverse) listen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const flip = () => {
    setFlipped(!flipped);
    if (!flipped && reverse) listen();
  };
  const heard = (r: HeardResult) => {
    const text = r.transcript.trim();
    if (!text) return;
    setSaid({ text, ok: containsTarget(text, say(card.en)).ok });
    setFlipped(true);
    listen();
  };
  const mistake = patternOf(card)?.turkishMistake;
  const frontText = reverse ? card.tr : card.en;
  const backText = reverse ? card.en : card.tr;
  const canHear = !reverse || flipped;

  return (
    <div className="step flip-step">
      <div
        className={`flip${flipped ? ' is-flipped' : ''}`}
        style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 30}deg)` } : undefined}
        role="button"
        tabIndex={0}
        aria-label={flipped ? `${backText}. Çevir` : `${frontText}. Çevir`}
        onClick={() => !dx && flip()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && flip()}
        onPointerDown={(e) => flipped && (start.current = e.clientX)}
        onPointerMove={(e) => start.current !== null && setDx(e.clientX - start.current)}
        onPointerUp={() => {
          if (start.current !== null && Math.abs(dx) > 90) onAnswer(dx > 0);
          start.current = null;
          setTimeout(() => setDx(0), 0);
        }}
      >
        <div className="flip-inner">
          <div className={`face front ${card.kind}`}>
            <span className="face-tag">
              {SOURCE_ICON[card.src]} {card.kind === 'word' ? 'Kelime' : 'Kalıp'}
            </span>
            <span className={`face-text${frontText.length > 28 ? ' long' : ''}`}>{frontText}</span>
          </div>
          <div className={`face back ${card.kind}`}>
            <span className="face-tag">{reverse ? '🇬🇧' : '🇹🇷'}</span>
            <span className={`face-text${backText.length > 28 ? ' long' : ''}`}>{backText}</span>
            <span className="face-sub">{frontText}</span>
            {card.note && card.note !== card.tr && <span className="face-note">{card.note}</span>}
            {mistake && (
              <span className="face-mistake">
                <s>{mistake.wrong}</s>
                <b>{mistake.right}</b>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="card-tools">
        <button className="round small soft" aria-label="Dinle" disabled={!canHear} onClick={() => listen()}>
          <Icon name="speaker" size={24} />
        </button>
        <button className="round small soft slow" aria-label="Yavaş dinle" disabled={!canHear} onClick={() => listen(0.7)}>
          🐢
        </button>
        {card.ex && (
          <button className="chip" aria-pressed={example} disabled={!canHear} onClick={() => setExample(!example)}>
            Örnek
          </button>
        )}
      </div>
      {said && (
        <p className={`said-line ${said.ok ? 'good' : 'bad'}`}>
          {said.ok ? '✓' : '✗'} <span>{said.text}</span>
        </p>
      )}
      {example && card.ex && (
        <button className="example-line" onClick={() => void speak(card.ex!, { accent })}>
          <Highlight text={card.ex} term={card.en} /> <Icon name="speaker" size={16} />
        </button>
      )}

      <div className="footer answer-row">
        {flipped ? (
          <>
            <button className={`${said && !said.ok ? 'primary' : 'secondary'} again`} onClick={() => onAnswer(false)}>
              ✗ Bilemedim
            </button>
            <button className={`${said && !said.ok ? 'secondary' : 'primary'} known`} onClick={() => onAnswer(true)}>
              ✓ Bildim
            </button>
          </>
        ) : voice ? (
          <div className="voice-answer">
            <TalkButton mode={voice} onResult={heard} label="İngilizcesini söyle" />
            <button className="link" onClick={flip}>
              Göster
            </button>
          </div>
        ) : (
          <button className="secondary" onClick={flip}>
            Çevir
          </button>
        )}
      </div>
    </div>
  );
}
