import { useEffect, useState } from 'react';
import { getPattern } from '../lib/content';
import { allItems, allSessions, getMeta, getSettings } from '../lib/db';
import { currentStep, stepLabel, testDue } from '../lib/placement';
import { getFocus } from '../lib/weakness';
import { weeklyUnseen } from '../lib/weekly';
import { sessionDay } from '../lib/day';
import { dueItems, getTodayPlan } from '../lib/srs';
import { ensureDailyDrills } from '../lib/drills';
import { syncDeck, todaysCards } from '../lib/deck';
import { isStandalone } from '../lib/speech';
import Bird from '../components/Bird';
import Icon from '../components/Icon';

type StartKind = 'quick' | 'deep' | 'extra' | 'review' | 'patterns' | 'writing' | 'listen' | 'test' | 'shadow' | 'micro' | 'clips' | 'talk' | 'cards' | 'diary' | 'camp';

interface HomeData {
  usable: number;
  pattern: string;
  patternFn: string;
  doneToday: boolean;
  remainingNew: number;
  due: number;
  cards: number;
  diary: boolean;
  focus: string | null;
  weak: string | null;
  weekReady: boolean;
  reducedLoad: boolean;
  testDue: boolean;
  speak: string;
  listen: string;
}

const MORE_KEY = 'eb-home-more';

export default function Home({ start }: { start: (kind: StartKind) => void }) {
  const [d, setD] = useState<HomeData | null>(null);
  const [more, setMore] = useState(() => {
    try {
      return localStorage.getItem(MORE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    void (async () => {
      const plan = await getTodayPlan();
      // Günün taze alıştırmalarını arka planda hazırla (oturum açılınca beklemesin)
      void ensureDailyDrills(plan.newIds, plan.patternId);
      const items = await allItems();
      const sessions = await allSessions();
      const done = (await getMeta('doneDays')) ?? [];
      const last = sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt)).at(-1);
      const p = getPattern(plan.patternId);
      const st = await getSettings();
      setD({
        usable: items.filter((i) => i.rung >= 5).length,
        pattern: p?.text ?? '',
        patternFn: p?.tr ?? '',
        doneToday: done.includes(sessionDay()),
        remainingNew: plan.newIds.filter((id) => !plan.introduced.includes(id)).length,
        due: (await dueItems()).length,
        // Deste her gün kendiliğinden büyür (havuzdan yeni kartlar, derste öğrenilenler)
        cards: todaysCards(await syncDeck()).length,
        diary: ((await getMeta('diary')) ?? []).some((e) => e.day === sessionDay()),
        focus: last?.reportLines.find((l) => l.startsWith('Yarın')) ?? null,
        weak: (await getFocus()).top?.title ?? null,
        weekReady: await weeklyUnseen(),
        reducedLoad: plan.reducedLoad,
        testDue: await testDue(),
        speak: stepLabel(currentStep(st, 'speak')),
        listen: stepLabel(currentStep(st, 'listen')),
      });
    })();
  }, []);

  if (!d) return null;

  const toggleMore = () => {
    setMore(!more);
    try {
      localStorage.setItem(MORE_KEY, more ? '0' : '1');
    } catch {
      /* yok */
    }
  };

  return (
    <main className="home">
      {!isStandalone() && (
        <div className="card warn-card">
          <b>Önce ana ekrana ekle:</b> Paylaş → Ana Ekrana Ekle
        </div>
      )}

      <div className="home-top">
        <span className="pill mint" title="Kullanabildiğin kelime">
          <Icon name="mic" size={16} /> {d.usable}
        </span>
        <span className="pill sun" title="Bekleyen tekrar">
          <Icon name="bolt" size={16} /> {d.due}
        </span>
        <button className="pill blue level-pill" title="Konuşma / dinleme seviyen" onClick={() => (location.hash = '#/report')}>
          <Icon name="mic" size={14} />
          {d.speak}
          <Icon name="ear" size={14} />
          {d.listen}
        </button>
      </div>

      <div className="home-hero">
        <Bird mood={d.doneToday ? 'happy' : 'idle'} size={76} />
        <div className="pattern-card">
          <div className="label">Günün kalıbı</div>
          <div className="text">{d.pattern}</div>
          <div className="fn">{d.patternFn}</div>
        </div>
      </div>

      {/* 1. Günün dersi */}
      {d.doneToday && <p className="done-line">✅ Bugünkü ders tamam</p>}
      {d.doneToday ? (
        <div className="start">
          <button className="primary" onClick={() => start('extra')}>
            {d.remainingNew > 0 ? `+${d.remainingNew} kelime` : 'Ekstra pratik'}
          </button>
        </div>
      ) : (
        <div className="mode-row">
          <button className="mode deep" onClick={() => start('deep')}>
            <Icon name="play" size={30} />
            Derin
            <small>15–20 dk</small>
          </button>
          <button className="mode" onClick={() => start('quick')}>
            <Icon name="bolt" size={30} />
            Hızlı
            <small>5 dk</small>
          </button>
        </div>
      )}
      {d.reducedLoad && <p className="muted small center">Çok tekrar birikti: bugün 5 yeni kelime.</p>}

      {(d.weekReady || d.testDue) && (
        <div className="notice-row">
          {d.weekReady && (
            <button className="notice week-ready" onClick={() => (location.hash = '#/week/-1')}>
              📊 Geçen haftanın raporu hazır
            </button>
          )}
          {d.testDue && (
            <button className="notice" onClick={() => start('test')}>
              🏁 Seviye testi zamanı
            </button>
          )}
        </div>
      )}

      {/* 2. Pratik */}
      <div className="tiles">
        <button className="tile talk talk-free-btn" onClick={() => start('talk')}>
          <Icon name="mic" size={30} />
          <b>Konuş</b>
          <small>Serbest konuşma</small>
        </button>
        <button className="tile listen" onClick={() => start('listen')}>
          <Icon name="ear" size={30} />
          <b>Dinle</b>
          <small>Kısa metinler</small>
        </button>
        <button className="tile cards cards-btn" onClick={() => start('cards')}>
          <Icon name="cards" size={30} />
          <b>Kartlar</b>
          <small>Kelime ve kalıp</small>
          {d.cards > 0 && <span className="badge">{d.cards}</span>}
        </button>
        <button className="tile clips clips-btn" onClick={() => start('clips')}>
          <Icon name="film" size={30} />
          <b>Sahneler</b>
          <small>Dizi ve film</small>
        </button>
      </div>

      <button className={`diary-line${d.diary ? ' done' : ''}`} onClick={() => start('diary')}>
        <span>🎙️ Günün 1 dakikası</span>
        {d.diary ? <b className="ok-mark">✓</b> : <Icon name="mic" size={18} />}
      </button>

      {/* 3. Daha fazla */}
      <button className="more-toggle" aria-expanded={more} onClick={toggleMore}>
        {more ? 'Daha az' : 'Daha fazla'} <span className="chev">{more ? '▲' : '▼'}</span>
      </button>
      {more && (
        <div className="more-grid">
          <button className="small-tile shadow-btn" onClick={() => start('shadow')}>
            <Icon name="wave" size={22} />
            Taklit
          </button>
          <button className="small-tile camp-btn" onClick={() => start('camp')}>
            <Icon name="mic" size={22} />
            Telaffuz
          </button>
          <button className="small-tile micro-btn" onClick={() => start('micro')}>
            <Icon name="tune" size={22} />
            Kulak
          </button>
          <button className="small-tile" onClick={() => start('writing')}>
            <Icon name="pen" size={22} />
            Cümle kur
          </button>
          <button className="small-tile" onClick={() => start('review')}>
            <Icon name="brain" size={22} />
            Kelime tekrarı
          </button>
          <button className="small-tile" onClick={() => start('patterns')}>
            <Icon name="flag" size={22} />
            Kalıp tekrarı
          </button>
          <button className="small-tile" onClick={() => start('test')}>
            <Icon name="chart" size={22} />
            Seviye testi
          </button>
        </div>
      )}

      {d.weak && (
        <button className="focus-line" onClick={() => (location.hash = '#/report')}>
          🎯 Odak: <b>{d.weak}</b>
        </button>
      )}
      {d.focus && !d.doneToday && <p className="muted small center">{d.focus}</p>}
    </main>
  );
}
