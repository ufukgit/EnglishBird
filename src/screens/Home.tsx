import { useEffect, useState } from 'react';
import { getPattern } from '../lib/content';
import { allItems, allSessions, getMeta, getSettings } from '../lib/db';
import { currentStep, stepLabel, testDue } from '../lib/placement';
import { getFocus } from '../lib/weakness';
import { weeklyUnseen } from '../lib/weekly';
import { sessionDay } from '../lib/day';
import { dueItems, getTodayPlan } from '../lib/srs';
import { ensureDailyDrills } from '../lib/drills';
import { isStandalone } from '../lib/speech';
import Bird from '../components/Bird';
import Icon from '../components/Icon';

interface HomeData {
  usable: number;
  pattern: string;
  patternFn: string;
  doneToday: boolean;
  remainingNew: number;
  due: number;
  focus: string | null;
  weak: string | null;
  weekReady: boolean;
  reducedLoad: boolean;
  testDue: boolean;
  speak: string;
  listen: string;
}

export default function Home({ start }: { start: (kind: 'quick' | 'deep' | 'extra' | 'review' | 'patterns' | 'writing' | 'listen' | 'test' | 'shadow' | 'micro' | 'clips' | 'talk') => void }) {
  const [d, setD] = useState<HomeData | null>(null);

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
        patternFn: p?.function ?? '',
        doneToday: done.includes(sessionDay()),
        remainingNew: plan.newIds.filter((id) => !plan.introduced.includes(id)).length,
        due: (await dueItems()).length,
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

  return (
    <main>
      {!isStandalone() && (
        <div className="card warn-card">
          <b>Önce ana ekrana ekle:</b> Paylaş → Ana Ekrana Ekle
        </div>
      )}

      <div className="home-top">
        <span className="pill mint" title="Kullanabildiğin kelime">
          <Icon name="mic" size={18} /> {d.usable} kelime
        </span>
        <span className="pill sun">
          <Icon name="bolt" size={18} /> {d.due} tekrar
        </span>
      </div>

      <div className="hero">
        <Bird mood={d.doneToday ? 'happy' : 'idle'} size={112} say={d.doneToday ? 'Bugün tamam!' : 'Hazır mısın?'} />
      </div>
      <div className="row center">
        <button className="pill blue level-pill" title="Konuşma / dinleme seviyen" onClick={() => (location.hash = '#/report')}>
          <Icon name="mic" size={14} />
          {d.speak}
          <Icon name="ear" size={14} />
          {d.listen}
        </button>
      </div>

      <div className="pattern-card">
        <div className="label">Günün kalıbı</div>
        <div className="text">{d.pattern}</div>
        <div className="fn">{d.patternFn}</div>
      </div>

      {d.reducedLoad && <p className="muted small center">Çok tekrar birikti: bugün 5 yeni kelime.</p>}

      {d.doneToday ? (
        <div className="start">
          <button className="primary" onClick={() => start('extra')}>
            {d.remainingNew > 0 ? `+${d.remainingNew} kelime` : 'Ekstra pratik'}
          </button>
        </div>
      ) : (
        <div className="mode-row" style={{ marginTop: 14 }}>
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
      {d.weekReady && (
        <button className="secondary test-btn week-ready" onClick={() => (location.hash = '#/week/-1')}>
          📊 Geçen haftanın raporu hazır
        </button>
      )}
      {d.testDue && (
        <button className="secondary test-btn" onClick={() => start('test')}>
          <Icon name="flag" size={26} />
          Seviye testi
          <small>~12 dk</small>
        </button>
      )}
      <button className="secondary listen-btn talk-free-btn" onClick={() => start('talk')}>
        <Icon name="mic" size={28} />
        Serbest konuşma
        <small>tur sınırı yok</small>
      </button>
      <div className="ear-row">
        <button className="secondary listen-btn" onClick={() => start('listen')}>
          <Icon name="ear" size={28} />
          Dinleme
          <small>2 kısa metin</small>
        </button>
        <button className="secondary listen-btn shadow-btn" onClick={() => start('shadow')}>
          <Icon name="wave" size={28} />
          Taklit
          <small>tonlama</small>
        </button>
        <button className="secondary listen-btn micro-btn" onClick={() => start('micro')}>
          <Icon name="tune" size={28} />
          Kulak
          <small>ses ayrımı</small>
        </button>
        <button className="secondary listen-btn clips-btn" onClick={() => start('clips')}>
          <Icon name="film" size={28} />
          Sahne
          <small>dizi/film</small>
        </button>
      </div>
      <div className="review-row three">
        <button className="secondary review-btn" onClick={() => start('review')}>
          <Icon name="brain" size={24} />
          <span>Kelime tekrarı</span>
        </button>
        <button className="secondary review-btn" onClick={() => start('patterns')}>
          <Icon name="flag" size={24} />
          <span>Kalıp tekrarı</span>
        </button>
        <button className="secondary review-btn" onClick={() => start('writing')}>
          <Icon name="pen" size={24} />
          <span>Cümle kur</span>
        </button>
      </div>
      {d.weak && (
        <button className="focus-line" onClick={() => (location.hash = '#/report')}>
          🎯 Odak: <b>{d.weak}</b>
        </button>
      )}
      {d.focus && !d.doneToday && <p className="muted small center">{d.focus}</p>}
    </main>
  );
}
