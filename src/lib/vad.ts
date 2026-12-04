// Eller serbest mod için konuşma sonu algılama.
// Whisper motorunda mikrofonun sesi Web Audio ile ölçülür: önce ortam gürültüsü ölçülür, sonra
// konuşma başlayıp ardından SILENCE_MS boyunca susulunca "bitti" denir. Safari motorunda ses
// akışına erişilemediği için ara yazıya bakılır: yazı bir süre değişmezse bitti sayılır.

export interface VadOptions {
  silenceMs?: number; // konuşmadan sonra bu kadar sessizlik → bitti
  noSpeechMs?: number; // hiç konuşma gelmezse bu sürede vazgeç
  maxMs?: number; // en uzun konuşma
}

export interface VadHandle {
  stop: () => void;
}

const DEFAULTS = { silenceMs: 1700, noSpeechMs: 9000, maxMs: 45000 };
const TICK = 50;

let ctx: AudioContext | null = null;

/** Dokunuş anında çağrılırsa iOS'ta ses bağlamı açılır (sonraki otomatik dinlemeler için). */
export function primeVad() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx ??= new Ctx();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

/**
 * Akıştaki konuşmayı izler. onEnd(true): konuştu ve sustu; onEnd(false): hiç konuşmadı.
 * measured=false: ses hiç ölçülemedi (bağlam açılamadı ya da hep sıfır) → "konuşmadı" kesin değil.
 */
export function watchStream(stream: MediaStream, onEnd: (spoke: boolean, measured: boolean) => void, o: VadOptions = {}): VadHandle {
  const opt = { ...DEFAULTS, ...o };
  primeVad();
  let src: MediaStreamAudioSourceNode | null = null;
  let an: AnalyserNode | null = null;
  try {
    if (ctx) {
      src = ctx.createMediaStreamSource(stream);
      an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
    }
  } catch {
    an = null;
  }
  const buf = new Float32Array(1024);
  const t0 = performance.now();
  let floor = 0;
  let floorN = 0;
  let speechMs = 0;
  let spoke = false;
  let quietMs = 0;
  let ended = false;
  let measured = false;
  const end = (s: boolean) => {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    try {
      src?.disconnect();
    } catch {
      /* yok say */
    }
    onEnd(s, measured);
  };
  const timer = setInterval(() => {
    const t = performance.now() - t0;
    if (t > opt.maxMs) return end(spoke);
    let rms = 0;
    if (an) {
      an.getFloatTimeDomainData(buf);
      for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
      rms = Math.sqrt(rms / buf.length);
      if (rms > 0.0003) measured = true;
    }
    // İlk 400 ms: ortam gürültüsü (konuşma çok erken başlarsa eşik yine de alt sınırda kalır)
    if (t < 400) {
      floor = (floor * floorN + rms) / ++floorN;
      return;
    }
    const thr = Math.max(0.012, Math.min(0.06, floor * 3));
    if (rms > thr) {
      speechMs += TICK;
      quietMs = 0;
      if (speechMs >= 200) spoke = true;
    } else {
      quietMs += TICK;
      if (!spoke && quietMs > 400) speechMs = 0; // tek tük gürültü konuşma sayılmaz
    }
    if (spoke && quietMs >= opt.silenceMs) end(true);
    else if (!spoke && t > opt.noSpeechMs) end(false);
  }, TICK);
  return { stop: () => end(spoke) };
}

/** Safari motoru: ara yazı değiştikçe note() çağrılır; yazı bir süre durursa bitti. */
export function watchText(onEnd: (spoke: boolean, measured: boolean) => void, o: VadOptions = {}): VadHandle & { note: (text: string) => void } {
  const opt = { ...DEFAULTS, ...o };
  const t0 = performance.now();
  let last = t0;
  let text = '';
  let ended = false;
  const end = (s: boolean) => {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    onEnd(s, true);
  };
  const timer = setInterval(() => {
    const now = performance.now();
    if (now - t0 > opt.maxMs) return end(!!text);
    if (text && now - last >= opt.silenceMs + 300) end(true);
    else if (!text && now - t0 > opt.noSpeechMs) end(false);
  }, 100);
  return {
    note: (t: string) => {
      if (t.trim() && t !== text) {
        text = t;
        last = performance.now();
      }
    },
    stop: () => end(!!text),
  };
}
