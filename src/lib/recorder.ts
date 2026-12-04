// Whisper ile ses tanıma: ses uygulamada kaydedilir (MediaRecorder), Worker üzerinden
// Whisper'a gönderilir. Safari'nin ses tanıması iOS'ta ses çaldıktan sonra sessiz kalabildiği
// için asıl yöntem budur.
//
// iOS notu: mikrofonu her basışta kapatıp yeniden açmak, ikinci açılışta bazen "sessiz" bir
// mikrofon veriyor (arada uygulama ses çaldıysa). Bu yüzden mikrofon oturum boyunca açık tutulur,
// kayıt başına yalnızca yeni bir MediaRecorder açılır; mikrofon susmuş/bitmişse yeniden alınır.
import { trackAudio } from './usage';
import { getSettings } from './db';
import { logDiag } from './diag';
import { stopSpeaking, type HeardResult, type TimedWord } from './voice';

// Whisper'ın sessizlikte uydurduğu tipik cümleler
const HALLUCINATIONS = new Set(['thank you.', 'thank you', 'thanks for watching.', 'you', 'bye.', 'bye', '.', 'thank you for watching.', 'thanks.']);

function pickMime(): { mime: string; ext: string } {
  const cands = [
    { mime: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
  ];
  for (const c of cands) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(c.mime)) return c;
  return { mime: '', ext: 'm4a' };
}

// ---------------------------------------------------------------------------
// Paylaşılan mikrofon

let shared: MediaStream | null = null;
let suspect = false; // son kayıt boş geldiyse bir sonrakinde mikrofonu yenile
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const IDLE_MS = 90_000;

function trackOk(s: MediaStream | null) {
  const t = s?.getAudioTracks()[0];
  return !!t && t.readyState === 'live' && t.enabled && !t.muted;
}

async function acquireMic(): Promise<{ stream: MediaStream; fresh: boolean }> {
  if (idleTimer) clearTimeout(idleTimer);
  if (shared && trackOk(shared) && !suspect) return { stream: shared, fresh: false };
  releaseMic();
  suspect = false;
  shared = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  return { stream: shared, fresh: true };
}

function scheduleRelease() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(releaseMic, IDLE_MS);
}

/** Mikrofonu kapat (oturumdan çıkınca, uygulama arka plana geçince) */
export function releaseMic() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  shared?.getTracks().forEach((t) => t.stop());
  shared = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') releaseMic();
  });
}

// ---------------------------------------------------------------------------
// Teşhis kaydı (Ayarlar → Ses tanıma kaydı)

export interface AsrLogEntry {
  at: string;
  engine: 'whisper' | 'safari';
  ms: number;
  bytes?: number;
  fresh?: boolean;
  track?: string;
  text: string;
  error?: string | null;
  noSpeech?: number;
}

const LOG_KEY = 'eb-asr-log';
export function asrLog(): AsrLogEntry[] {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]') as AsrLogEntry[];
  } catch {
    return [];
  }
}
export function logAsr(e: AsrLogEntry) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify([e, ...asrLog()].slice(0, 20)));
  } catch {
    /* depolama yok */
  }
}

// ---------------------------------------------------------------------------

/** Sesi Worker üzerinden Whisper'a gönder */
async function postAudio(blob: Blob, lang: string): Promise<{ ok: boolean; status: number; text: string; noSpeech: number; words: TimedWord[] }> {
  const s = await getSettings();
  const form = new FormData();
  const ext = blob.type.includes('webm') ? 'webm' : 'm4a';
  form.set('file', blob, `speech.${ext}`);
  form.set('language', lang.slice(0, 2));
  const res = await fetch(s.workerUrl.replace(/\/$/, '') + '/api/transcribe', {
    method: 'POST',
    headers: { authorization: `Bearer ${s.secret}` },
    body: form,
  });
  if (!res.ok) {
    logDiag('ses-tanima', `Whisper cevap vermedi (${res.status})`, await res.text().catch(() => ''));
    return { ok: false, status: res.status, text: '', noSpeech: 1, words: [] };
  }
  const j = (await res.json()) as { text?: string; noSpeech?: number; words?: TimedWord[]; provider?: string; fallback?: string; left?: number };
  trackAudio(j.provider, j.words?.length ? j.words[j.words.length - 1].end + 0.5 : blob.size / 4000, j.fallback, j.left);
  return { ok: true, status: res.status, text: (j.text ?? '').trim(), noSpeech: j.noSpeech ?? 0, words: Array.isArray(j.words) ? j.words : [] };
}

// Canlı yazı: konuşurken kaydın o ana kadarki kısmı aralıklarla yazıya dökülür
let livePreview = true;
export function setLivePreview(on: boolean) {
  livePreview = on;
}
const LIVE_EVERY_MS = 1800;
const LIVE_MAX = 6; // bir konuşmada en fazla bu kadar ara istek

export class WhisperListener {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private starting: Promise<void> | null = null;
  private error: string | null = null;
  private fresh = false;
  private trackState = '';
  // canlı önizleme: ayrı bir kaydedici (asıl kayıt etkilenmesin)
  private liveRec: MediaRecorder | null = null;
  private liveChunks: Blob[] = [];
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private liveBusy = false;
  private liveCount = 0;
  private stopped = false;

  constructor(
    private onInterim: (text: string) => void,
    private lang = 'en-US',
  ) {}

  static supported() {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  private startLive(stream: MediaStream, mime: string) {
    try {
      this.liveChunks = [];
      this.liveCount = 0;
      this.liveRec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      this.liveRec.ondataavailable = (e) => e.data.size && this.liveChunks.push(e.data);
      this.liveRec.start(600);
      this.liveTimer = setInterval(() => void this.liveTick(), LIVE_EVERY_MS);
    } catch {
      this.liveRec = null; // canlı önizleme olmadan devam
    }
  }

  private async liveTick() {
    if (this.stopped || this.liveBusy || this.liveCount >= LIVE_MAX || !this.liveRec) return;
    const blob = new Blob(this.liveChunks, { type: this.liveRec.mimeType || 'audio/mp4' });
    if (blob.size < 4000) return;
    this.liveBusy = true;
    this.liveCount++;
    try {
      const r = await postAudio(blob, this.lang);
      if (!this.stopped && r.ok && r.text && !HALLUCINATIONS.has(r.text.toLowerCase())) this.onInterim(r.text);
    } catch {
      /* canlı önizleme hatası asıl sonucu etkilemez */
    } finally {
      this.liveBusy = false;
    }
  }

  private stopLive() {
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.liveTimer = null;
    try {
      if (this.liveRec && this.liveRec.state !== 'inactive') this.liveRec.stop();
    } catch {
      /* yok say */
    }
    this.liveRec = null;
    this.liveChunks = [];
  }

  start() {
    stopSpeaking();
    this.stopped = false;
    this.chunks = [];
    this.error = null;
    this.startedAt = performance.now();
    this.onInterim('');
    this.starting = (async () => {
      try {
        const { stream, fresh } = await acquireMic();
        this.fresh = fresh;
        const t = stream.getAudioTracks()[0];
        this.trackState = `${t?.readyState}${t?.muted ? '/muted' : ''}`;
        const { mime } = pickMime();
        this.recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
        // Zaman dilimi vermeden: Safari'de tek parça, eksiksiz dosya
        this.recorder.start();
        if (livePreview) this.startLive(stream, mime);
      } catch (e) {
        this.error = (e as Error).name === 'NotAllowedError' ? 'not-allowed' : (e as Error).message;
        releaseMic();
      }
    })();
  }

  /** Kayıt başladıktan sonra mikrofon akışı (eller serbest modda sessizlik ölçümü için). */
  async stream(): Promise<MediaStream | null> {
    await this.starting;
    return this.recorder ? shared : null;
  }

  async stop(): Promise<HeardResult> {
    await this.starting;
    this.stopped = true;
    this.stopLive();
    const durationMs = Math.round(performance.now() - this.startedAt);
    const rec = this.recorder;
    if (!rec) {
      const r = { transcript: '', confidence: null, durationMs, error: this.error ?? 'no-recorder' };
      logAsr({ at: new Date().toISOString(), engine: 'whisper', ms: durationMs, text: '', error: r.error });
      return r;
    }
    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      try {
        rec.stop();
      } catch {
        resolve();
      }
      setTimeout(resolve, 1500);
    });
    this.recorder = null;
    scheduleRelease();
    const type = rec.mimeType || pickMime().mime || 'audio/mp4';
    const blob = new Blob(this.chunks, { type });
    if (blob.size < 1500 || durationMs < 400) {
      suspect = blob.size < 1500 && durationMs >= 400; // uzun bastı ama veri yok: mikrofon bozuk
      logAsr({ at: new Date().toISOString(), engine: 'whisper', ms: durationMs, bytes: blob.size, fresh: this.fresh, track: this.trackState, text: '', error: 'too-short' });
      return { transcript: '', confidence: null, durationMs, error: 'too-short' };
    }
    const r = { ...(await this.transcribe(blob, durationMs)), audio: blob };
    if (!r.transcript) suspect = true; // ses alınamadı: bir dahaki sefere mikrofonu yenile
    return r;
  }

  private async transcribe(blob: Blob, durationMs: number): Promise<HeardResult> {
    const base: AsrLogEntry = { at: new Date().toISOString(), engine: 'whisper', ms: durationMs, bytes: blob.size, fresh: this.fresh, track: this.trackState, text: '' };
    try {
      const r = await postAudio(blob, this.lang);
      if (!r.ok) {
        logAsr({ ...base, error: `transcribe-${r.status}` });
        return { transcript: '', confidence: null, durationMs, error: `transcribe-${r.status}` };
      }
      // Sessizlik uydurmasını ayıkla; gerçek ama sessiz konuşmayı atma
      const text = HALLUCINATIONS.has(r.text.toLowerCase()) || (r.noSpeech > 0.85 && r.text.split(/\s+/).length < 3) ? '' : r.text;
      logAsr({ ...base, text: r.text, noSpeech: r.noSpeech, error: text ? null : 'no-speech' });
      return { transcript: text, confidence: 1 - r.noSpeech, durationMs, error: text ? null : 'no-speech', words: text ? r.words : [] };
    } catch (e) {
      logAsr({ ...base, error: (e as Error).message });
      return { transcript: '', confidence: null, durationMs, error: (e as Error).message };
    }
  }

  abort() {
    this.stopped = true;
    this.stopLive();
    try {
      this.recorder?.stop();
    } catch {
      /* yok say */
    }
    this.recorder = null;
    scheduleRelease();
  }
}
