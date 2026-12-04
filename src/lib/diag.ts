// Teşhis kaydı: Worker'a giden isteklerin hataları tek yerde (cihazda, son 60 kayıt).
// Ayarlar → Teşhis sayfası bunları ve bağlantı testlerini gösterir; ekran görüntüsüyle sorun bildirilir.

export type DiagArea = 'ses' | 'yapay-zeka' | 'kesit' | 'ses-tanima' | 'yedek' | 'worker' | 'bildirim';

export interface DiagEntry {
  at: string;
  area: DiagArea;
  msg: string;
  detail?: string;
}

const KEY = 'eb-diag';

export function diagLog(): DiagEntry[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as DiagEntry[];
  } catch {
    return [];
  }
}

export function logDiag(area: DiagArea, msg: string, detail?: string) {
  try {
    const e: DiagEntry = { at: new Date().toISOString(), area, msg: msg.slice(0, 200), detail: detail?.slice(0, 500) };
    localStorage.setItem(KEY, JSON.stringify([e, ...diagLog()].slice(0, 60)));
  } catch {
    /* depolama yok */
  }
}

export function clearDiag() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* yok */
  }
}
