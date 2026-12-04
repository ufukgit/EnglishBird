// Günün 1 dakikası: günün sorusu → ~1 dk konuş → kısa düzeltme + doğal hali; kaydını sonra dinle.
import { useEffect, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import { FixList, NaturalBox } from '../components/Retell';
import TalkButton from '../components/TalkButton';
import { workerConfigured } from '../lib/api';
import { sessionDay } from '../lib/day';
import { getSettings, type Settings } from '../lib/db';
import { diaryAudio, diaryEntries, evaluateDiary, playBlob, promptFor, saveDiary, stopBlob, type DiaryEntry } from '../lib/diary';
import { wordCount } from '../lib/retell';
import { stopSpeaking, type HeardResult } from '../lib/voice';

const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

/** Kayıt çalma düğmesi (ses cihazda yoksa gizli) */
export function PlayDay({ day, label }: { day: string; label: string }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    void diaryAudio(day).then((b) => setBlob(b ?? null));
    return () => stopBlob();
  }, [day]);
  if (!blob) return null;
  return (
    <button
      className={`chip play-day${on ? ' on' : ''}`}
      aria-label={label || 'Kaydı dinle'}
      onClick={() => {
        if (on) return stopBlob();
        setOn(true);
        playBlob(blob, () => setOn(false));
      }}
    >
      {on ? '⏹' : '▶'} {label}
    </button>
  );
}

export default function Diary({ onExit }: { onExit: () => void }) {
  const today = sessionDay();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [entries, setEntries] = useState<DiaryEntry[] | null>(null);
  const [skip, setSkip] = useState(0);
  const [heard, setHeard] = useState<HeardResult | null>(null);
  const [redo, setRedo] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(0);
  const [short, setShort] = useState(false);
  const [past, setPast] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    void (async () => {
      setSettings(await getSettings());
      setEntries(await diaryEntries());
      setOnline(await workerConfigured());
    })();
    return () => {
      stopSpeaking();
      stopBlob();
    };
  }, []);

  if (!settings || !entries) return null;
  const todays = entries.find((e) => e.day === today);
  const [q, qTr] = todays && !redo ? [todays.prompt, ''] : promptFor(today, skip);
  const first = entries.find((e) => e.audio && e.day !== today);

  const got = async (h: HeardResult) => {
    if (wordCount(h.transcript) < 8) return setShort(true);
    setShort(false);
    setHeard(h);
    setError('');
    try {
      const fb = await evaluateDiary({ prompt: q, cefr: settings.level, heard: h });
      const r = await saveDiary({ prompt: q, heard: h, fb });
      setAdded(r.added);
      setEntries(await diaryEntries());
      setHeard(null);
      setRedo(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const top = (
    <div className="topbar">
      <button className="ghost" onClick={onExit} aria-label="Çık">
        <Icon name="close" size={26} />
      </button>
      <span className="free-title">Günün 1 dakikası</span>
    </div>
  );

  // Değerlendiriliyor / hata
  if (heard)
    return (
      <main className="session diary">
        {top}
        <div className="step">
          <Bird mood={error ? 'sad' : 'think'} size={90} say={error ? 'Değerlendiremedim' : 'Dinliyorum…'} />
          <p className="interim">{heard.transcript}</p>
          {error && (
            <>
              <p className="bad small center">{error}</p>
              <div className="footer">
                <button className="primary" onClick={() => void got(heard)}>
                  Tekrar dene
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    );

  // Bugünün sonucu
  if (todays && !redo)
    return (
      <main className="session diary">
        {top}
        <div className="step">
          <Bird mood="happy" size={72} say="Bugünkü kaydın hazır" />
          <p className="diary-q small">{todays.prompt}</p>
          <div className="diary-stats">
            <span>
              <b>{todays.words}</b> kelime
            </span>
            {todays.wpm != null && (
              <span>
                <b>{todays.wpm}</b> kelime/dk
              </span>
            )}
            <span>
              <b>{todays.sec}</b> sn
            </span>
          </div>
          <div className="row center">
            <PlayDay day={today} label="Kaydım" />
            {first && <PlayDay day={first.day} label={`İlk kaydım (${dm(first.day)})`} />}
          </div>
          {todays.goodTr && (
            <div className="feedback good">
              <div className="title">
                <Icon name="check" size={22} stroke={3} /> {todays.goodTr}
              </div>
            </div>
          )}
          <FixList fixes={todays.corrections} accent={settings.accent} />
          {todays.natural && <NaturalBox text={todays.natural} accent={settings.accent} />}
          {added > 0 && <p className="muted small center">{added} düzeltme tekrar kartlarına eklendi.</p>}
          {!todays.audio && <p className="muted small center">Ses kaydı yalnızca Whisper ses tanımada saklanır.</p>}
          <PastList entries={entries} open={past} toggle={() => setPast(!past)} />
          <div className="footer">
            <button className="secondary" onClick={() => setRedo(true)}>
              Yeniden kaydet
            </button>
            <button className="primary go" onClick={onExit}>
              Tamam
            </button>
          </div>
        </div>
      </main>
    );

  // Kayıt
  return (
    <main className="session diary">
      {top}
      <div className="step">
        <Bird mood="listen" size={80} say={short ? 'Biraz daha anlat 🙂' : 'Bir dakika, sadece sen'} />
        <div className="card diary-card">
          <p className="diary-q">{q}</p>
          {qTr && <p className="muted small">{qTr}</p>}
          <button className="link small" onClick={() => setSkip(skip + 1)}>
            Başka soru
          </button>
        </div>
        <p className="muted center small">Mükemmel olmasın, akıcı olsun. Takılırsan devam et.</p>
        {online ? (
          <div className="retell-mic">
            <TalkButton mode="tap" onResult={(h) => void got(h)} label="Kaydı başlat" />
          </div>
        ) : (
          <p className="bad center small">Bunun için Ayarlar'da Worker adresi gerekli.</p>
        )}
        {entries.length > 0 && <PastList entries={entries} open={past} toggle={() => setPast(!past)} />}
        {redo && (
          <div className="footer">
            <button className="secondary" onClick={() => setRedo(false)}>
              Vazgeç
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

function PastList({ entries, open, toggle }: { entries: DiaryEntry[]; open: boolean; toggle: () => void }) {
  const list = [...entries].reverse().slice(0, 30);
  return (
    <>
      <button className="more-toggle" aria-expanded={open} onClick={toggle}>
        Önceki kayıtlar ({entries.length}) <span className="chev">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="diary-past">
          {list.map((e) => (
            <div key={e.day} className="diary-row">
              <b>{dm(e.day)}</b>
              <span className="muted small">
                {e.words} kelime{e.wpm != null ? ` · ${e.wpm}/dk` : ''}
              </span>
              {e.audio && <PlayDay day={e.day} label="" />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
