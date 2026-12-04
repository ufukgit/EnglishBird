// YouTube IFrame API sarmalayıcısı: bir aralığı (başlangıç–bitiş) istenen hızda oynatır, bitince durur.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  setPlaybackRate(r: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT!);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('YouTube yüklenemedi'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export interface YouTubeHandle {
  /** from–to aralığını oynatır; bitince (ya da durdurulunca) çözülür. */
  playRange(from: number, to: number, rate?: number): Promise<void>;
  stop(): void;
  /** Oynatıcının o anki konumu (sn). */
  currentTime(): number;
}

const ERR_TR: Record<number, string> = {
  2: 'Video bağlantısı hatalı.',
  5: 'Bu video tarayıcıda oynatılamıyor.',
  100: 'Video bulunamadı ya da kaldırılmış.',
  101: 'Sahibi bu videonun başka sitelerde oynatılmasına izin vermiyor. Aynı sahnenin başka bir yüklemesini dene.',
  150: 'Sahibi bu videonun başka sitelerde oynatılmasına izin vermiyor. Aynı sahnenin başka bir yüklemesini dene.',
};

interface Props {
  videoId: string;
  start: number;
  end?: number; // yoksa videonun sonuna kadar
  hideSubs?: boolean; // alttaki gömülü altyazı bandını örter
  onPlaying?: (playing: boolean) => void;
  onTime?: (t: number) => void;
  onDuration?: (sec: number) => void; // video yüklenince süresi
  controls?: boolean; // önizlemede YouTube düğmeleri
}

const YouTube = forwardRef<YouTubeHandle, Props>(function YouTube({ videoId, start, end, hideSubs, onPlaying, onTime, onDuration, controls }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef<Promise<void> | null>(null);
  const run = useRef<{ timer: number; resolve: () => void } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tapHint, setTapHint] = useState(false);
  const cb = useRef({ onPlaying, onTime, onDuration });
  cb.current = { onPlaying, onTime, onDuration };

  useEffect(() => {
    let alive = true;
    const el = document.createElement('div');
    host.current?.appendChild(el);
    ready.current = new Promise<void>((resolve) => {
      loadApi()
        .then((YT) => {
          if (!alive) return;
          player.current = new YT.Player(el, {
            videoId,
            host: 'https://www.youtube-nocookie.com',
            width: '100%',
            height: '100%',
            playerVars: {
              playsinline: 1,
              start: Math.floor(start),
              ...(end ? { end: Math.ceil(end) } : {}),
              rel: 0,
              modestbranding: 1,
              cc_load_policy: 0,
              iv_load_policy: 3,
              fs: 0,
              disablekb: controls ? 0 : 1,
            },
            events: {
              onReady: () => {
                resolve();
                // Süre bazen hemen gelmez: birkaç kez dene
                let n = 0;
                const poll = () => {
                  const d = player.current?.getDuration?.() ?? 0;
                  if (d > 0) cb.current.onDuration?.(d);
                  else if (n++ < 20) setTimeout(poll, 300);
                };
                poll();
              },
              onError: (e: { data: number }) => setError(ERR_TR[e.data] ?? 'Video oynatılamadı.'),
              onStateChange: (e: { data: number }) => {
                if (e.data === 1) setTapHint(false);
                cb.current.onPlaying?.(e.data === 1);
                if (e.data === 0) finish();
              },
            },
          });
        })
        .catch(() => setError('YouTube’a ulaşılamadı. İnternet bağlantını kontrol et.'));
    });
    return () => {
      alive = false;
      finish();
      try {
        player.current?.destroy();
      } catch {
        /* zaten kapalı */
      }
      player.current = null;
      el.remove();
    };
  }, [videoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = () => {
    const r = run.current;
    if (!r) return;
    run.current = null;
    clearInterval(r.timer);
    try {
      player.current?.pauseVideo();
    } catch {
      /* yok */
    }
    cb.current.onPlaying?.(false);
    r.resolve();
  };

  useImperativeHandle(ref, () => ({
    async playRange(from, to, rate = 1) {
      finish();
      await ready.current;
      const p = player.current;
      if (!p) return;
      return new Promise<void>((resolve) => {
        p.setPlaybackRate(rate);
        p.seekTo(from, true);
        p.playVideo();
        const began = Date.now();
        const timer = window.setInterval(() => {
          const t = p.getCurrentTime();
          cb.current.onTime?.(t);
          // iPhone: ilk oynatmayı videonun kendisine dokunarak başlatmak gerekebilir
          if (p.getPlayerState() !== 1 && Date.now() - began > 2500 && t < from + 0.2) setTapHint(true);
          if (t >= to) finish();
          else if (Date.now() - began > ((to - from) / rate) * 1000 + 15000) finish(); // takılırsa
        }, 150);
        run.current = { timer, resolve };
      });
    },
    stop: finish,
    currentTime: () => {
      try {
        return player.current?.getCurrentTime() ?? 0;
      } catch {
        return 0;
      }
    },
  }));

  return (
    <div className="yt-wrap">
      <div className="yt-frame" ref={host} />
      {hideSubs && !error && <div className="yt-subcover" aria-hidden="true" />}
      {error && (
        <div className="yt-error">
          <p>{error}</p>
          <a className="chip" href={`https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(start)}s`} target="_blank" rel="noreferrer">
            YouTube’da aç
          </a>
        </div>
      )}
      {tapHint && !error && <p className="yt-hint">▶ iPhone’da ilk seferde videonun üstüne dokun</p>}
    </div>
  );
});

export default YouTube;
