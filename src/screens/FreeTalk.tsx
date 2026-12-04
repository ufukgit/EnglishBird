// Serbest konuşma: konu, seviye ve tür seçilir; tur sınırı olmadan konuşulur, sonunda düzeltme kartları.
import { useEffect, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import { backupToCloud } from '../lib/api';
import { getBuddy, saveBuddy, type BuddyMemory } from '../lib/buddy';
import { getMeta, getSettings, type Settings } from '../lib/db';
import { freeChat } from '../lib/scenario';
import type { Cefr, Domain, ScenarioSkeleton } from '../lib/types';
import ScenarioPlay from './ScenarioPlay';

const LEVELS: Cefr[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

export const TOPICS: { domain: Domain; tr: string; en: string }[] = [
  { domain: 'social', tr: 'Hafta sonu, arkadaşlar', en: 'weekends, friends and free time' },
  { domain: 'food', tr: 'Yemek', en: 'food, cooking and eating out' },
  { domain: 'travel', tr: 'Seyahat', en: 'travel and holidays' },
  { domain: 'work', tr: 'İş ve okul', en: 'work, studies and future plans' },
  { domain: 'home', tr: 'Ev ve mahalle', en: 'home life and the neighbourhood' },
  { domain: 'health', tr: 'Sağlık ve spor', en: 'health, sport and staying well' },
  { domain: 'shopping', tr: 'Alışveriş', en: 'shopping and things people buy' },
  { domain: 'transport', tr: 'Şehirde ulaşım', en: 'getting around the city' },
  { domain: 'phone', tr: 'Telefon ve teknoloji', en: 'phones, apps and technology' },
  { domain: 'services', tr: 'Günlük işler', en: 'everyday errands like banks, repairs and deliveries' },
  { domain: 'conflict', tr: 'Küçük dertler', en: 'small everyday problems and how people deal with them' },
  { domain: 'opinion', tr: 'Fikirler, gündem', en: 'opinions on everyday topics in the news' },
];

interface Choice {
  level: Cefr;
  kind: 'chat' | 'scene';
  topic: number; // TOPICS sırası; -1: kendi konum
  own: string;
}

export default function FreeTalk({ onExit }: { onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [patternId, setPatternId] = useState('');
  const [c, setC] = useState<Choice>({ level: 'A2', kind: 'chat', topic: 0, own: '' });
  const [playing, setPlaying] = useState<{ preset?: ScenarioSkeleton; domain: Domain; key: number } | null>(null);
  const [memory, setMemory] = useState<BuddyMemory | null>(null);
  const [memOpen, setMemOpen] = useState(false);

  useEffect(() => {
    if (!playing) void getBuddy().then(setMemory);
  }, [playing]);
  const forget = async (next: BuddyMemory) => {
    await saveBuddy(next);
    setMemory(next);
  };

  useEffect(() => {
    void (async () => {
      const s = await getSettings();
      setSettings(s);
      setC((x) => ({ ...x, level: s.level }));
      setPatternId((await getMeta('plan'))?.patternId ?? '');
    })();
  }, []);

  if (!settings) return <Bird mood="think" size={100} />;

  const start = () => {
    const pick = c.topic >= 0 ? TOPICS[c.topic] : null;
    const domain: Domain = pick?.domain ?? 'social';
    const en = pick ? pick.en : c.own.trim() || TOPICS[0].en;
    setPlaying({
      domain,
      preset: c.kind === 'chat' ? freeChat(domain, en, pick ? pick.tr : c.own.trim(), c.level, settings.accent) : undefined,
      key: Date.now(),
    });
  };

  if (playing)
    return (
      <main className="session">
        <div className="topbar">
          <button className="ghost" onClick={onExit} aria-label="Çık">
            <Icon name="close" size={26} />
          </button>
          <span className="free-title">Serbest konuşma</span>
        </div>
        <ScenarioPlay
          key={playing.key}
          level={c.level}
          micMode={settings.micMode}
          domains={[playing.domain]}
          todayIds={[]}
          patternId={patternId}
          length="deep"
          preset={playing.preset}
          free={c.kind}
          onDone={() => {
            setPlaying(null);
            void backupToCloud().catch(() => undefined);
          }}
        />
      </main>
    );

  const canStart = c.topic >= 0 || c.own.trim().length > 2;
  return (
    <main className="session free-talk">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <span className="free-title">Serbest konuşma</span>
      </div>
      <div className="step">
        <Bird mood="happy" size={64} say="Ne konuşalım?" />

        <h2>Tür</h2>
        <div className="segmented">
          <button aria-pressed={c.kind === 'chat'} onClick={() => setC({ ...c, kind: 'chat' })}>
            Sohbet
          </button>
          <button aria-pressed={c.kind === 'scene'} onClick={() => setC({ ...c, kind: 'scene', topic: Math.max(0, c.topic) })}>
            Senaryo
          </button>
        </div>
        <p className="muted small">
          {c.kind === 'chat' ? 'Bir arkadaşla rahat sohbet: deneyimlerini, fikirlerini anlat, soru sor.' : 'Seçtiğin alanda bir canlandırma: amaç ve beklenmedik bir olay var.'}
        </p>

        <h2>Konu</h2>
        <div className="topic-grid">
          {TOPICS.map((t, i) => (
            <button key={t.domain} className="chip" aria-pressed={c.topic === i} onClick={() => setC({ ...c, topic: i })}>
              {t.tr}
            </button>
          ))}
          {c.kind === 'chat' && (
            <button className="chip" aria-pressed={c.topic === -1} onClick={() => setC({ ...c, topic: -1 })}>
              ✏️ Kendi konum
            </button>
          )}
        </div>
        {c.kind === 'chat' && c.topic === -1 && (
          <label className="field">
            <span>Konu (İngilizce ya da Türkçe)</span>
            <input value={c.own} placeholder="ör. my favourite TV series" onChange={(e) => setC({ ...c, own: e.target.value })} />
          </label>
        )}

        {c.kind === 'chat' && memory && memory.facts.length > 0 && (
          <div className="card buddy-memory">
            <button className="link" onClick={() => setMemOpen(!memOpen)}>
              🧠 Seni hatırlıyorum: {memory.facts.length} not {memOpen ? '▲' : '▼'}
            </button>
            {memOpen && (
              <>
                {memory.facts.map((f) => (
                  <div key={f} className="vocab-row">
                    <span className="small">{f}</span>
                    <button className="link" aria-label="Unut" onClick={() => void forget({ ...memory, facts: memory.facts.filter((x) => x !== f) })}>
                      ✕
                    </button>
                  </div>
                ))}
                <p className="muted small">Sohbette anlattıklarından kısa notlar; sadece bu cihazda ve kendi yedeğinde durur. Yanlış olanı ✕ ile sil.</p>
                <button className="chip" onClick={() => confirm('Bütün notlar silinsin mi?') && void forget({ facts: [], chats: [] })}>
                  Hepsini unut
                </button>
              </>
            )}
          </div>
        )}

        <h2>Seviye</h2>
        <div className="segmented">
          {LEVELS.map((l) => (
            <button key={l} aria-pressed={c.level === l} onClick={() => setC({ ...c, level: l })}>
              {l}
            </button>
          ))}
        </div>
        <p className="muted small">Tur sınırı yok. Bitirince en fazla 3 düzeltme kartı çıkar ve tekrar kuyruğuna girer.</p>

        <div className="footer">
          <button className="primary go" disabled={!canStart} onClick={start}>
            Başla
          </button>
        </div>
      </div>
    </main>
  );
}
