// Konuşmalardaki düzeltmeler (senaryo, anlatma, günlük) hata kartı olarak tekrar kuyruğuna girer.
import { getItem, putItem, type ErrorData } from './db';
import { newItemState } from './srs';

export const errorId = (better: string) => `err-${better.toLowerCase().replace(/[^a-z]+/g, '-').slice(0, 40)}`;

/** Her düzeltme bir hata kartı (aynı doğru cümle varsa günceller). Dönüş: kaydedilen sayısı. */
export async function saveCorrections(cs: Partial<ErrorData>[]): Promise<number> {
  let n = 0;
  for (const c of cs) {
    if (!c.quote || !c.better || c.quote.trim().toLowerCase() === c.better.trim().toLowerCase()) continue;
    const id = errorId(c.better);
    const it = (await getItem(id)) ?? newItemState(id, 'error');
    it.error = { quote: c.quote, better: c.better, whyTr: c.whyTr ?? '', kind: c.kind ?? 'grammar', tag: c.tag };
    if (!it.card) it.card = null; // ilk gün sonu planlamasında oluşturulur
    await putItem(it);
    n++;
  }
  return n;
}
