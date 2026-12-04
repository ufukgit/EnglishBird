// Kendi kelimelerim: kesitlerde ve sohbetlerde karşılaşılan kelime/ifadeler tek dokunuşla tekrara girer.
// - Kelime havuzunda varsa: yeni öğe sırasının başına eklenir (tüm basamak merdiveniyle öğrenilir).
// - Yoksa: "kelime kartı" olur (hata kartı altyapısı, kind 'vocab'): Türkçesini gör, İngilizcesini söyle.
import { allItems, getItem, getMeta, putItem, setMeta } from './db';
import { WORDS } from './content';
import { newItemState, scheduleFirstDay } from './srs';
import { sessionDay } from './day';

export type AddResult = 'queued' | 'added' | 'exists';

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const vocabId = (en: string) => `voc-${norm(en).replace(/[^a-z]+/g, '-').slice(0, 40)}`;

let byText: Map<string, string> | null = null;
function wordIdFor(en: string) {
  byText ??= new Map(WORDS.map((w) => [norm(w.text), w.id]));
  return byText.get(norm(en)) ?? byText.get(norm(en).replace(/^(to|a|an|the) /, ''));
}

/** Kelime ya da ifadeyi tekrara ekler. example: geçtiği cümle (kartta gösterilir). */
export async function addToReview(en: string, tr: string, example = ''): Promise<AddResult> {
  en = en.trim();
  if (!en) return 'exists';
  const wid = wordIdFor(en);
  if (wid) {
    if (await getItem(wid)) return 'exists';
    const q = (await getMeta('queue')) ?? [];
    if (q.includes(wid) || (await getMeta('plan'))?.newIds.includes(wid)) return 'exists';
    await setMeta('queue', [wid, ...q.filter((x) => x !== wid)]);
    return 'queued';
  }
  const id = vocabId(en);
  if (await getItem(id)) return 'exists';
  const it = newItemState(id, 'error');
  it.error = { quote: tr.trim() || '?', better: en, whyTr: example.slice(0, 200), kind: 'vocab', tag: 'vocab' };
  // Bugün eklenen ertesi gün sorulur (dueItems bugün tanıtılanları almaz)
  scheduleFirstDay(it, false);
  await putItem(it);
  return 'added';
}

/** Daha önce eklenmiş mi (düğmeyi "eklendi" göstermek için). */
export async function inReview(en: string): Promise<boolean> {
  const wid = wordIdFor(en);
  if (wid) return !!(await getItem(wid)) || ((await getMeta('queue')) ?? []).includes(wid);
  return !!(await getItem(vocabId(en)));
}

export async function myWordCount(): Promise<{ total: number; today: number }> {
  const v = (await allItems()).filter((i) => i.error?.kind === 'vocab');
  return { total: v.length, today: v.filter((i) => i.introducedOn === sessionDay()).length };
}
