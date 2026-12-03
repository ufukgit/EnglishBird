// Kelime tekrarı: neyi tekrar edeceğini seç.
import { useEffect, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import { getWord } from '../lib/content';
import { reviewPools, type ReviewSource } from '../lib/srs';

const OPTIONS: { src: ReviewSource; title: string; sub: string; icon: string }[] = [
  { src: 'due', title: 'Vadesi gelenler', sub: 'Unutmadan önce tekrar zamanı gelenler', icon: 'clock' },
  { src: 'weak', title: 'Zorlandıkların', sub: 'En çok yanlış yaptığın kelimeler', icon: 'bolt' },
  { src: 'today', title: 'Bugün öğrendiklerin', sub: 'Bugünkü kelimeleri pekiştir', icon: 'brain' },
  { src: 'mixed', title: 'Karışık', sub: 'Öğrendiğin tüm kelimelerden rastgele', icon: 'book' },
];

export default function ReviewMenu({ start, back }: { start: (src: ReviewSource) => void; back: () => void }) {
  const [pools, setPools] = useState<Record<ReviewSource, string[]> | null>(null);
  useEffect(() => {
    void reviewPools().then(setPools);
  }, []);
  const total = pools ? pools.mixed.length : 0;

  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={back} aria-label="Geri">
          <Icon name="close" size={26} />
        </button>
      </div>
      <Bird mood="happy" size={80} say="Neyi tekrar edelim?" />
      {pools && total === 0 && <p className="muted center">Henüz öğrendiğin kelime yok. Önce bir günlük oturum yap.</p>}
      <div className="review-options">
        {OPTIONS.map((o) => {
          const n = pools?.[o.src].length ?? 0;
          return (
            <button key={o.src} className="review-opt" disabled={!pools || n === 0} onClick={() => start(o.src)}>
              <span className="ic">
                <Icon name={o.icon} size={26} />
              </span>
              <span className="txt">
                <b>{o.title}</b>
                <small>{o.sub}</small>
              </span>
              <span className="count">{n}</span>
            </button>
          );
        })}
      </div>
      {pools && pools.weak.length > 0 && (
        <p className="muted small center">
          En zorlandıkların: {pools.weak.slice(0, 4).map((id) => getWord(id)?.text).join(', ')}
        </p>
      )}
      <p className="muted small center">Her seferinde en fazla 10 kelime, her biri üç farklı yönden.</p>
    </main>
  );
}
