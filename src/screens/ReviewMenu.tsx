// Kelime tekrarı: neyi tekrar edeceğini seç.
import { useEffect, useState } from 'react';
import Bird from '../components/Bird';
import Icon from '../components/Icon';
import { getPattern, getWord } from '../lib/content';
import { reviewPools, type ReviewSource } from '../lib/srs';

type Opt = { src: ReviewSource; title: string; sub: string; icon: string };
const OPTIONS: Record<'word' | 'pattern', Opt[]> = {
  word: [
    { src: 'due', title: 'Vadesi gelenler', sub: 'Unutmadan önce tekrar zamanı gelenler', icon: 'clock' },
    { src: 'weak', title: 'Zorlandıkların', sub: 'En çok yanlış yaptığın kelimeler', icon: 'bolt' },
    { src: 'today', title: 'Bugün öğrendiklerin', sub: 'Bugünkü kelimeleri pekiştir', icon: 'brain' },
    { src: 'mixed', title: 'Karışık', sub: 'Öğrendiğin tüm kelimelerden rastgele', icon: 'book' },
  ],
  pattern: [
    { src: 'due', title: 'Vadesi gelenler', sub: 'Tekrar zamanı gelen kalıplar', icon: 'clock' },
    { src: 'weak', title: 'Zorlandıkların', sub: 'Kullanmakta zorlandığın kalıplar', icon: 'bolt' },
    { src: 'today', title: 'Günün kalıbı', sub: 'Bugünkü kalıbı pekiştir', icon: 'brain' },
    { src: 'mixed', title: 'Karışık', sub: 'Öğrendiğin tüm kalıplardan rastgele', icon: 'book' },
  ],
};

export default function ReviewMenu({ type = 'word', start, back }: { type?: 'word' | 'pattern'; start: (src: ReviewSource) => void; back: () => void }) {
  const [pools, setPools] = useState<Record<ReviewSource, string[]> | null>(null);
  useEffect(() => {
    void reviewPools(type).then(setPools);
  }, [type]);
  const name = (id: string) => (type === 'word' ? getWord(id)?.text : getPattern(id)?.text);
  const total = pools ? pools.mixed.length : 0;

  return (
    <main className="session">
      <div className="topbar">
        <button className="ghost" onClick={back} aria-label="Geri">
          <Icon name="close" size={26} />
        </button>
      </div>
      <Bird mood="happy" size={80} say={type === 'word' ? 'Hangi kelimeler?' : 'Hangi kalıplar?'} />
      {pools && total === 0 && (
        <p className="muted center">Henüz öğrendiğin {type === 'word' ? 'kelime' : 'kalıp'} yok. Önce bir günlük oturum yap.</p>
      )}
      <div className="review-options">
        {OPTIONS[type].map((o) => {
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
          En zorlandıkların: {pools.weak.slice(0, type === 'word' ? 4 : 2).map(name).join(', ')}
        </p>
      )}
      <p className="muted small center">
        {type === 'word' ? 'Her seferinde en fazla 10 kelime, her biri üç farklı yönden.' : 'Her seferinde en fazla 5 kalıp, her biri dört farklı yönden.'}
      </p>
    </main>
  );
}
