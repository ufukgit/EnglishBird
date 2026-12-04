// Worker istemcisi. Worker adresi ve gizli anahtar Ayarlar'dan girilir; yoksa sessizce atlanır.
import { exportAll, getSettings } from './db';
import { logDiag } from './diag';

/** Worker isteği (adres/anahtar yoksa null). */
export async function workerFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  return call(path, init);
}

async function call(path: string, init: RequestInit = {}): Promise<Response | null> {
  const s = await getSettings();
  if (!s.workerUrl || !s.secret) return null;
  const url = s.workerUrl.replace(/\/$/, '') + path;
  return fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), authorization: `Bearer ${s.secret}`, 'content-type': 'application/json' },
  });
}

export async function workerConfigured() {
  const s = await getSettings();
  return !!(s.workerUrl && s.secret);
}

/** O günün oturumu bitti: kalan hatırlatmalar gönderilmez. Ardından yedek alınır. */
export async function notifySessionDone(day: string) {
  try {
    await call('/api/session-done', { method: 'POST', body: JSON.stringify({ date: day }) });
    await backupToCloud();
  } catch {
    /* çevrimdışı: sorun değil */
  }
}

export async function backupToCloud(): Promise<boolean> {
  try {
    const res = await call('/api/backup', { method: 'PUT', body: JSON.stringify(await exportAll()) });
    if (res && !res.ok) logDiag('yedek', `Buluta yedeklenemedi (${res.status})`, await res.text().catch(() => ''));
    return !!res?.ok;
  } catch (e) {
    logDiag('yedek', 'Buluta yedeklenemedi: sunucuya ulaşılamadı', String(e));
    return false;
  }
}

/** key: listCloudBackups'tan bir kopya; yoksa en son yedek. */
export async function restoreFromCloud(key?: string) {
  const res = await call('/api/backup' + (key ? `?key=${encodeURIComponent(key)}` : ''));
  if (!res?.ok) throw new Error('Bulut yedeği alınamadı.');
  const data = await res.json();
  if (!data) throw new Error('Bulutta yedek yok.');
  return data;
}

export interface CloudBackup {
  key: string; // backup | backup-prev | backup:YYYY-MM-DD | backup:keep:<zaman>
  at: string;
  items: number;
  sessions: number;
  bytes: number;
}

export async function listCloudBackups(): Promise<CloudBackup[]> {
  const res = await call('/api/backups');
  if (!res?.ok) throw new Error(res ? `Yedek listesi alınamadı (${res.status}).` : 'Worker bağlı değil.');
  return res.json();
}

export async function testWorker(): Promise<string> {
  try {
    const res = await call('/api/backup');
    if (!res) return 'Adres veya anahtar eksik.';
    if (res.status === 401) return 'Anahtar yanlış.';
    return res.ok ? 'Bağlantı tamam.' : `Hata: ${res.status}`;
  } catch (e) {
    return `Ulaşılamadı: ${(e as Error).message}`;
  }
}

// ---------- Günlük hatırlatma (Web Push) ----------

function b64ToBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export async function enableReminders(): Promise<string> {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      return 'Bildirim yalnızca ana ekrandan açılan uygulamada çalışır.';
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') return `Bildirim izni yok (${perm}). iPhone Ayarlar → Bildirimler → EnglishBird.`;
    const keyRes = await call('/api/push/key');
    if (!keyRes?.ok) return `Worker anahtar vermedi (${keyRes?.status ?? 'bağlı değil'}).`;
    const { key } = (await keyRes.json()) as { key: string };
    const reg = await navigator.serviceWorker.ready;
    const old = await reg.pushManager.getSubscription();
    if (old) await old.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) as BufferSource });
    const res = await call('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub) });
    if (!res?.ok) return `Abonelik kaydedilemedi (${res?.status}).`;
    const { host } = (await res.json()) as { host?: string };
    return `Hatırlatmalar açık (${host}). 20:00–01:00 saat başı, oturum bitince durur.`;
  } catch (e) {
    return `Hata: ${(e as Error).name}: ${(e as Error).message}`;
  }
}

/** Test bildirimi. delay saniye sonra gönderilir; bu sürede uygulamayı kapat. */
export async function testReminder(delay = 10): Promise<string> {
  try {
    const res = await call('/api/push/test', { method: 'POST', body: JSON.stringify({ delay }) });
    if (!res) return 'Worker bağlı değil.';
    const j = (await res.json().catch(() => ({}))) as { status?: number; body?: string; host?: string; error?: string };
    if (j.error) return 'Önce "Hatırlatmaları aç" düğmesine bas.';
    if (j.status && j.status < 300) return `Gönderildi (${j.host}, ${j.status}). Gelmediyse bana bu satırı yaz.`;
    return `Bildirim sunucusu reddetti: ${j.status} ${j.body ?? ''} (${j.host})`;
  } catch (e) {
    return `Hata: ${(e as Error).message}`;
  }
}

// ---------- İnsan sesi (Worker /api/tts) ----------

export interface SpeechAudio {
  blob: Blob;
  source: string; // aura | cache | melo
}

/** Metni Worker'da seslendirir. Bağlı değilse, kota dolduysa ya da 8 sn'de gelmezse null. */
export async function fetchSpeech(body: { text: string; voice: string; lite: boolean; store: boolean }): Promise<SpeechAudio | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await call('/api/tts', { method: 'POST', body: JSON.stringify(body), signal: ctl.signal });
    if (!res) return null;
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio/')) {
      const t = await res.text().catch(() => '');
      logDiag('ses', `İnsan sesi alınamadı (${res.status}); iPhone sesine geçildi`, t);
      return null;
    }
    const blob = await res.blob();
    return blob.size > 100 ? { blob, source: res.headers.get('x-tts-source') ?? 'aura' } : null;
  } catch (e) {
    logDiag('ses', ctl.signal.aborted ? 'İnsan sesi 8 sn içinde gelmedi; iPhone sesine geçildi' : 'İnsan sesi: sunucuya ulaşılamadı', String(e));
    return null;
  } finally {
    clearTimeout(timer);
  }
}
