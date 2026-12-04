import { useEffect, useRef, useState } from 'react';
import type { HeardResult } from '../lib/voice';
import { asrSupported, createListener, currentAsrEngine, type ListenerLike } from '../lib/asr';
import { logAsr } from '../lib/recorder';
import { primeVad, watchStream, watchText, type VadHandle } from '../lib/vad';
import Icon from './Icon';

interface Props {
  mode: 'hold' | 'tap';
  onResult: (r: HeardResult) => void;
  disabled?: boolean;
  label?: string;
  lang?: string;
  /** Eller serbest: bu sayı her arttığında kendiliğinden dinlemeye başlar, susunca biter (0: kapalı). */
  auto?: number;
  /** Eller serbest dinleme sürerken duraklat (ör. yardım istenince). */
  pause?: boolean;
}

/** Bas-konuş düğmesi. "hold": basılı tut, bırakınca biter. "tap": dokun başlat, dokun bitir. */
export default function TalkButton({ mode, onResult, disabled, label, lang, auto = 0, pause }: Props) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [denied, setDenied] = useState(false);
  const [empty, setEmpty] = useState(false);
  const listener = useRef<ListenerLike | null>(null);
  const [busy, setBusy] = useState(false);
  const [handsFree, setHandsFree] = useState(false); // bu dinleme otomatik mi başladı
  const vad = useRef<VadHandle | null>(null);
  const textVad = useRef<ReturnType<typeof watchText> | null>(null);
  const autoDone = useRef(auto); // açılışta değil, ancak sonraki tetikte dinlemeye başla
  const stopRef = useRef<() => void>(() => undefined);

  useEffect(
    () => () => {
      vad.current?.stop();
      textVad.current?.stop();
      listener.current?.abort();
    },
    [],
  );

  // Eller serbest: yeni tetikte (karşı taraf sustuğunda) dinlemeye başla.
  useEffect(() => {
    if (!auto || auto === autoDone.current || disabled || pause || listening || busy) return;
    autoDone.current = auto;
    start(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, disabled, pause, listening, busy]);

  // Yardım istenince otomatik dinlemeyi bırak (sonuç gönderilmez).
  useEffect(() => {
    if (pause && listening && handsFree) cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pause]);

  if (!asrSupported()) {
    return <p className="bad">Bu tarayıcıda ses tanıma yok. Safari kullan.</p>;
  }

  const endVad = () => {
    vad.current?.stop();
    textVad.current?.stop();
    vad.current = textVad.current = null;
  };

  function start(isAuto = false) {
    if (disabled || listening || busy) return;
    if (auto) primeVad(); // dokunuş anında ses bağlamını aç (iOS)
    setInterim('');
    setEmpty(false);
    setHandsFree(isAuto || !!auto);
    const onInterim = (t: string) => {
      setInterim(t);
      textVad.current?.note(t);
    };
    const l = createListener(onInterim, lang);
    listener.current = l;
    l.start();
    setListening(true);
    if (isAuto || auto) {
      // Susunca kendiliğinden bitir: Whisper'da ses düzeyi, Safari'de ara yazı izlenir.
      // Konuşma yoksa (ve ses ölçülebildiyse) kaydı göndermeden bırak: boşuna Whisper isteği olmasın.
      const finish = (spoke: boolean, measured: boolean) => {
        if (spoke || !measured) return stopRef.current();
        cancel();
        setEmpty(true);
      };
      if (l.stream) {
        void l.stream().then((s) => {
          if (listener.current !== l) return;
          vad.current = s ? watchStream(s, finish) : watchText(finish);
        });
      } else textVad.current = watchText(finish);
    }
  }

  function cancel() {
    endVad();
    listener.current?.abort();
    listener.current = null;
    setListening(false);
    setInterim('');
  }

  const stop = async () => {
    if (!listening || !listener.current) return;
    endVad();
    setListening(false);
    setBusy(true);
    const r = await listener.current.stop();
    setBusy(false);
    listener.current = null;
    if (currentAsrEngine() === 'safari') logAsr({ at: new Date().toISOString(), engine: 'safari', ms: r.durationMs, text: r.transcript, error: r.error });
    if (r.error === 'not-allowed' || r.error === 'service-not-allowed') {
      setDenied(true);
      return;
    }
    // Hiç ses alınamadıysa yanlış sayma: tekrar denet.
    if (!r.transcript.trim()) {
      setEmpty(true);
      return;
    }
    setEmpty(false);
    onResult(r);
  };
  stopRef.current = () => void stop();

  const handlers =
    mode === 'hold' && !auto
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            start();
          },
          onPointerUp: stop,
          onPointerCancel: stop,
        }
      : { onClick: () => (listening ? void stop() : start()) };

  return (
    <div className="talk">
      {listening && (
        <p className="interim live">
          <span className="rec-dot" />
          {interim || (handsFree ? 'dinliyorum — susunca gönderirim' : currentAsrEngine() === 'whisper' ? 'dinliyorum…' : '…')}
        </p>
      )}
      {busy && <p className="interim">{interim ? `${interim} …` : '…'}</p>}
      <button className={`talk-btn${listening ? ' on' : ''}`} disabled={disabled || busy} aria-label={label ?? 'Konuş'} {...handlers}>
        <Icon name="mic" size={52} stroke={2.2} />
      </button>
      {empty && !listening && <p className="hint">{auto ? 'Duyamadım. Hazır olunca mikrofona dokun.' : 'Duyamadım, tekrar dene.'}</p>}
      {denied && (
        <p className="help-card small">
          Mikrofon izni yok. iPhone Ayarlar → Uygulamalar → Safari → Mikrofon → <b>İzin Ver</b>. Sonra tekrar dene.
        </p>
      )}
      <span className="talk-label">
        {listening ? (mode === 'hold' && !auto ? 'Bırak' : 'Bitir') : (label ?? (mode === 'hold' && !auto ? 'Basılı tut' : 'Dokun'))}
      </span>
    </div>
  );
}
