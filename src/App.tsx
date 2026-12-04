import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import Home from './screens/Home';
// Ana ekran dışındaki ekranlar ayrı parçalar: açılışta yalnız ana ekranın kodu çalışır.
const SpeechTest = lazy(() => import('./test/SpeechTest'));
const Session = lazy(() => import('./screens/Session'));
const Report = lazy(() => import('./screens/Report'));
const Library = lazy(() => import('./screens/Library'));
const ReviewMenu = lazy(() => import('./screens/ReviewMenu'));
const Listen = lazy(() => import('./screens/Listen'));
const LevelTest = lazy(() => import('./screens/LevelTest'));
const Weekly = lazy(() => import('./screens/Weekly'));
const Shadow = lazy(() => import('./screens/Shadow'));
const Micro = lazy(() => import('./screens/Micro'));
const Clips = lazy(() => import('./screens/Clips'));
const FreeTalk = lazy(() => import('./screens/FreeTalk'));
const Diag = lazy(() => import('./screens/Diag'));
const Cards = lazy(() => import('./screens/Cards'));
const Diary = lazy(() => import('./screens/Diary'));
const PronCamp = lazy(() => import('./screens/PronCamp'));
import type { ReviewSource } from './lib/srs';
import Icon from './components/Icon';
import { getSettings } from './lib/db';
import { setSfxEnabled } from './lib/sfx';
import { setAsrEngine } from './lib/asr';
import { setHumanVoice } from './lib/tts';
import { setLivePreview } from './lib/recorder';
import { setPronunciationCheck } from './lib/pronounce';

function useHash() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(location.hash || '#/');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

const go = (h: string) => (location.hash = h);

function Screens() {
  const hash = useHash();

  useEffect(() => {
    // iOS'un verileri silmemesi için kalıcı depolama iste (ana ekrandan açıldığında genelde verilir).
    void navigator.storage?.persist?.().catch(() => undefined);
    void getSettings().then((st) => {
      setSfxEnabled(st.sfx);
      setLivePreview(st.live);
      setPronunciationCheck(st.pron);
      // Whisper Worker gerektirir; bağlı değilse Safari'ye düş.
      setAsrEngine(st.asr === 'whisper' && st.workerUrl && st.secret ? 'whisper' : 'safari');
      setHumanVoice(st.voice !== 'device' && !!st.workerUrl && !!st.secret);
    });
  }, []);

  if (hash === '#/test') return <SpeechTest />;
  if (hash === '#/review') return <ReviewMenu start={(src) => go(`#/session/review/${src}`)} back={() => go('#/')} />;
  if (hash === '#/review/patterns')
    return <ReviewMenu type="pattern" start={(src) => go(`#/session/patterns/${src}`)} back={() => go('#/')} />;
  const patternMatch = hash.match(/^#\/session\/patterns\/(due|weak|today|mixed|custom)$/);
  if (patternMatch) return <Session key={hash} kind="patterns" source={patternMatch[1] as ReviewSource} onExit={() => go(patternMatch[1] === 'custom' ? '#/library' : '#/review/patterns')} />;
  const reviewMatch = hash.match(/^#\/session\/review\/(due|weak|today|mixed|custom)$/);
  if (reviewMatch) return <Session key={hash} kind="review" source={reviewMatch[1] as ReviewSource} onExit={() => go(reviewMatch[1] === 'custom' ? '#/library' : '#/review')} />;
  if (hash === '#/listen') return <Listen key={hash} onExit={() => go('#/')} />;
  if (hash === '#/shadow') return <Shadow key={hash} onExit={() => go('#/')} />;
  if (hash === '#/micro') return <Micro key={hash} onExit={() => go('#/')} />;
  if (hash === '#/clips') return <Clips key={hash} onExit={() => go('#/')} />;
  if (hash === '#/talk') return <FreeTalk key={hash} onExit={() => go('#/')} />;
  if (hash === '#/cards') return <Cards key={hash} onExit={() => go('#/')} />;
  if (hash === '#/diary') return <Diary key={hash} onExit={() => go('#/')} />;
  if (hash === '#/camp') return <PronCamp key={hash} onExit={() => go('#/')} />;
  if (hash === '#/diag') return <Diag key={hash} onExit={() => go('#/library')} />;
  if (hash === '#/level') return <LevelTest key={hash} onExit={() => go('#/')} />;
  const weekMatch = /^#\/week(?:\/(-?\d+))?$/.exec(hash);
  if (weekMatch) return <Weekly key={hash} offset={weekMatch[1] ? Math.min(0, +weekMatch[1]) : 0} onExit={() => go('#/report')} />;
  if (hash === '#/session/writing') return <Session key={hash} kind="writing" onExit={() => go('#/')} />;
  const sessionMatch = hash.match(/^#\/session\/(quick|deep|extra)$/);
  if (sessionMatch) return <Session key={hash} kind={sessionMatch[1] as 'quick' | 'deep' | 'extra'} onExit={() => go('#/')} />;

  const tab = hash === '#/report' ? 'report' : hash === '#/library' ? 'library' : 'home';
  return (
    <>
      <div className="page">
        {tab === 'home' && (
          <Home
            start={(k) => go(k === 'review' ? '#/review' : k === 'patterns' ? '#/review/patterns' : k === 'listen' ? '#/listen' : k === 'test' ? '#/level' : k === 'shadow' ? '#/shadow' : k === 'micro' ? '#/micro' : k === 'clips' ? '#/clips' : k === 'talk' ? '#/talk' : k === 'cards' ? '#/cards' : k === 'diary' ? '#/diary' : k === 'camp' ? '#/camp' : `#/session/${k}`)}
          />
        )}
        <Suspense fallback={<Loading />}>
          {tab === 'report' && <Report />}
          {tab === 'library' && <Library />}
        </Suspense>
      </div>
      <nav className="tabs">
        <button aria-pressed={tab === 'home'} onClick={() => go('#/')}>
          <Icon name="home" size={26} />
          Ana
        </button>
        <button aria-pressed={tab === 'report'} onClick={() => go('#/report')}>
          <Icon name="chart" size={26} />
          Rapor
        </button>
        <button aria-pressed={tab === 'library'} onClick={() => go('#/library')}>
          <Icon name="book" size={26} />
          Kütüphane
        </button>
      </nav>
    </>
  );
}

const Loading = () => <div className="screen-loading" aria-label="Yükleniyor" />;

export default function App(): ReactNode {
  return (
    <Suspense fallback={<Loading />}>
      <Screens />
    </Suspense>
  );
}
