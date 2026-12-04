// Haftalık rapor ekranı: konuşma süresi, iki seviye ve değişimi, en büyük 3 zayıf yön + ne yapacağın.
import { useEffect, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import { stepLabel } from '../lib/placement';
import { markWeekSeen, weekLabel, weeklyReport, type WeeklyReport, type WeekStats } from '../lib/weekly';
import { StepBar } from './LevelTest';
import { fluencyHistory, weeklyTrend, type FluencyMetrics } from '../lib/fluency';
import { firstAndLatest, type DiaryEntry } from '../lib/diary';
import { PlayDay } from './Diary';

const mins = (ms: number) => Math.round(ms / 60000);

function Delta({ now, before, unit = '' }: { now: number; before: number; unit?: string }) {
  const d = now - before;
  if (!before && !now) return null;
  if (d === 0) return <span className="delta same">= geçen hafta</span>;
  return (
    <span className={`delta ${d > 0 ? 'up' : 'down'}`}>
      {d > 0 ? '▲' : '▼'} {Math.abs(d)}
      {unit}
    </span>
  );
}

function LevelRow({ icon, name, now, start }: { icon: 'mic' | 'ear'; name: string; now: number | null; start: number | null }) {
  if (now == null) return null;
  const d = start == null ? 0 : now - start;
  return (
    <>
      <div className="level-head">
        <Icon name={icon} size={22} /> {name}
        <span className={`delta ${d > 0 ? 'up' : d < 0 ? 'down' : 'same'}`}>{d === 0 ? 'aynı' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} basamak`}</span>
        <b className="level-big">{stepLabel(now)}</b>
      </div>
      <StepBar value={now} prev={start ?? undefined} />
    </>
  );
}

const STATUS = {
  better: { icon: '✅', text: 'düzeliyor' },
  gone: { icon: '✅', text: 'artık zayıf yön değil' },
  same: { icon: '➖', text: 'aynı' },
  worse: { icon: '⚠️', text: 'kötüleşti' },
} as const;

function pct(a: number, b: number) {
  return b ? `%${Math.round((a / b) * 100)}` : '—';
}

function birdSay(w: WeekStats, current: boolean) {
  if (!w.sessions) return current ? 'Bu hafta henüz yoksun!' : 'Bu hafta boş geçmiş.';
  const m = mins(w.speakingMs);
  return `${w.days} gün, ${m} dk konuştun!`;
}

export default function Weekly({ offset: start = 0, onExit }: { offset?: number; onExit: () => void }) {
  const [offset, setOffset] = useState(start);
  const [r, setR] = useState<WeeklyReport | null>(null);
  const [trend, setTrend] = useState<{ key: string; m: FluencyMetrics }[]>([]);
  const [voice, setVoice] = useState<{ first: DiaryEntry; latest: DiaryEntry } | null>(null);

  useEffect(() => {
    setR(null);
    void (async () => {
      const rep = await weeklyReport(offset);
      setR(rep);
      setTrend(weeklyTrend(await fluencyHistory(), rep.week.key));
      // Bu haftanın sonuna kadarki son günlük kaydı, ilk kayıtla
      setVoice(await firstAndLatest(new Date(Date.parse(rep.week.key) + 6 * 86400000).toISOString().slice(0, 10)));
      if (offset < 0) await markWeekSeen(rep.week.key);
    })();
  }, [offset]);

  if (!r) return null;
  const { week: w, prev: p } = r;
  return (
    <main className="session weekly">
      <div className="topbar">
        <button className="ghost" onClick={onExit} aria-label="Çık">
          <Icon name="close" size={26} />
        </button>
        <div className="week-nav">
          <button className="ghost" aria-label="Önceki hafta" onClick={() => setOffset(offset - 1)}>
            ‹
          </button>
          <b>{r.current ? 'Bu hafta' : weekLabel(w)}</b>
          <button className="ghost" aria-label="Sonraki hafta" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>
            ›
          </button>
        </div>
      </div>
      {r.current && <p className="muted small center">{weekLabel(w)} · pazar akşamı tamamlanır</p>}

      <div className="hero">
        <Bird mood={w.sessions ? 'happy' : 'sad'} size={96} say={birdSay(w, r.current)} />
      </div>

      <div className="stats">
        <div className="stat mint">
          <Icon name="mic" size={24} />
          <span className="v">{mins(w.speakingMs)} dk</span>
          <span className="k">konuşma</span>
          <Delta now={mins(w.speakingMs)} before={mins(p.speakingMs)} unit=" dk" />
        </div>
        <div className="stat blue">
          <Icon name="ear" size={24} />
          <span className="v">{mins(w.listeningMs)} dk</span>
          <span className="k">dinleme</span>
          <Delta now={mins(w.listeningMs)} before={mins(p.listeningMs)} unit=" dk" />
        </div>
        <div className="stat sun">
          <Icon name="bolt" size={24} />
          <span className="v">{w.days}/7</span>
          <span className="k">pratik günü</span>
          <Delta now={w.days} before={p.days} />
        </div>
      </div>

      <div className="card week-grid">
        <div>
          <span className="v">{w.scenarios ? `${w.scenarioOk}/${w.scenarios}` : '—'}</span>
          <span className="k">senaryoda hedefe ulaştın</span>
        </div>
        <div>
          <span className="v">{pct(w.qFirst, w.qTotal)}</span>
          <span className="k">dinlemede ilk seferde doğru{p.qTotal ? ` (önce ${pct(p.qFirst, p.qTotal)})` : ''}</span>
        </div>
        <div>
          <span className="v">{pct(w.dictHit, w.dictWords)}</span>
          <span className="k">diktede yakaladığın{p.dictWords ? ` (önce ${pct(p.dictHit, p.dictWords)})` : ''}</span>
        </div>
        <div>
          <span className="v">{w.newWords}</span>
          <span className="k">yeni kelime</span>
        </div>
        <div>
          <span className="v">{w.usedWords}</span>
          <span className="k">kelimeyi cümlede kullandın</span>
        </div>
        <div>
          <span className="v">{w.listenTexts}</span>
          <span className="k">dinleme metni</span>
        </div>
      </div>

      {(w.speak != null || w.listen != null) && (
        <>
          <h2>Seviye</h2>
          <div className="card level-card">
            <LevelRow icon="mic" name="Konuşma" now={w.speak} start={w.speakStart} />
            <LevelRow icon="ear" name="Dinleme" now={w.listen} start={w.listenStart} />
          </div>
        </>
      )}

      <Fluency trend={trend} />
      {voice && <VoiceCompare {...voice} />}

      <h2>Bu haftanın 3 zayıf yönü</h2>
      {r.top.length === 0 ? (
        <p className="muted small">Yeterli kanıt yok. Senaryo ve dinleme yaptıkça burada görünür.</p>
      ) : (
        r.top.map((t, i) => (
          <div key={t.key} className="card weak-card">
            <div className="weak-head">
              <span className="weak-num">{i + 1}</span>
              <b>{t.title}</b>
            </div>
            {t.evidence && <p className="muted small">{t.evidence}</p>}
            <p className="weak-action">👉 {t.action}</p>
          </div>
        ))
      )}

      {r.lastFocus.length > 0 && (
        <>
          <h2>Geçen haftanın odağı</h2>
          <div className="card">
            {r.lastFocus.map((f) => (
              <div key={f.title} className="day-row">
                <span>{STATUS[f.status].icon}</span>
                <b>{f.title}</b>
                <span className="muted small">{STATUS[f.status].text}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="footer">
        <button className="primary go" onClick={onExit}>
          Tamam
        </button>
      </div>
    </main>
  );
}

/** Akıcılık: bu hafta ve geçen hafta + son 8 haftanın konuşma hızı (tek seri çubuk grafik) */
function Fluency({ trend }: { trend: { key: string; m: FluencyMetrics }[] }) {
  const [tip, setTip] = useState<number | null>(null);
  if (!trend.length) return null;
  const w = trend[trend.length - 1].m;
  const p = trend[trend.length - 2]?.m;
  if (!trend.some((t) => t.m.n)) return null;
  const max = Math.max(...trend.map((t) => t.m.wpm ?? 0), 1);
  const dm = (k: string) => `${k.slice(8, 10)}.${k.slice(5, 7)}`;
  const row = (k: string, v: number | null, pv: number | null | undefined, fmt: (x: number) => string, higherBetter: boolean) =>
    v == null ? null : (
      <div className="fl-row" key={k}>
        <span className="muted">{k}</span>
        <span>
          <b>{fmt(v)}</b>{' '}
          {pv != null && Math.abs(v - pv) / Math.max(1, Math.abs(pv)) >= 0.05 && (
            <span className={`delta ${(v > pv) === higherBetter ? 'up' : 'down'}`}>
              {v > pv ? '▲' : '▼'} geçen hafta {fmt(pv)}
            </span>
          )}
        </span>
      </div>
    );
  return (
    <>
      <h2>Akıcılık</h2>
      <div className="card fluency-card">
        {w.n === 0 ? (
          <p className="muted small">Bu hafta konuşma (senaryo ya da sohbet) yok.</p>
        ) : (
          <>
            {row('Hız', w.wpm, p?.wpm, (x) => `${x} kelime/dk`, true)}
            {row('Tur başına', w.turnWords, p?.turnWords, (x) => `${x} kelime`, true)}
            {row('Uzun duraklama', w.pausesPer100, p?.pausesPer100, (x) => `100 kelimede ${x}`, false)}
            {row('Yardım', w.helpRate, p?.helpRate, (x) => `turların %${Math.round(x * 100)}`, false)}
          </>
        )}
        <p className="label fl-chart-title">Konuşma hızı, son 8 hafta (kelime/dk)</p>
        <div className="fl-chart" role="img" aria-label={trend.map((t) => `${dm(t.key)}: ${t.m.wpm ?? 'yok'}`).join(', ')}>
          {tip != null && (
            <span className="fl-tip">
              {dm(trend[tip].key)} haftası · {trend[tip].m.wpm != null ? `${trend[tip].m.wpm} kelime/dk · ${trend[tip].m.n} konuşma` : 'ölçüm yok'}
            </span>
          )}
          {trend.map((t, i) => (
            <button
              key={t.key}
              className="fl-col"
              aria-label={`${dm(t.key)} haftası: ${t.m.wpm ?? 'ölçüm yok'}`}
              onPointerEnter={() => setTip(i)}
              onPointerLeave={() => setTip(null)}
              onClick={() => setTip(tip === i ? null : i)}
            >
              <span className={`fl-bar${i === trend.length - 1 ? ' now' : ''}${t.m.wpm ? '' : ' empty'}`} style={{ height: t.m.wpm ? `${Math.max(4, (t.m.wpm / max) * 78)}%` : 0 }} />
              {i === trend.length - 1 && t.m.wpm != null && <span className="fl-val">{t.m.wpm}</span>}
            </button>
          ))}
        </div>
        <div className="fl-axis">
          <span>{dm(trend[0].key)}</span>
          <span>bu hafta</span>
        </div>
        <p className="muted small">Hız ve tur uzunluğu artarken duraklama ve yardım azalıyorsa akıcılaşıyorsun. Ana dili İngilizce olanlar sohbette dakikada ~120–160 kelime konuşur.</p>
      </div>
    </>
  );
}

/** Günün 1 dakikası: ilk kayıt ile en son kayıt yan yana — gelişimi kulağınla duy */
function VoiceCompare({ first, latest }: { first: DiaryEntry; latest: DiaryEntry }) {
  const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
  const col = (e: DiaryEntry, t: string) => (
    <div className="vc-col">
      <span className="label">{t}</span>
      <b>{dm(e.day)}</b>
      <span className="muted small">
        {e.words} kelime{e.wpm != null ? ` · ${e.wpm}/dk` : ''}
      </span>
      <PlayDay day={e.day} label="Dinle" />
    </div>
  );
  return (
    <>
      <h2>Sesin: ilk gün ve şimdi</h2>
      <div className="card voice-compare">
        {col(first, 'İlk kayıt')}
        {col(latest, 'Son kayıt')}
      </div>
    </>
  );
}
