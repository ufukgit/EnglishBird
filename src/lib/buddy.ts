// Sohbet arkadaşı hafızası: serbest sohbetlerde kullanıcının kendisi hakkında anlattıkları kısa notlar
// olarak saklanır (cihazda, meta 'buddy'; bulut yedeğine de girer). Sonraki sohbetin sistem
// istemine eklenir: arkadaş "Sınavın nasıl geçti?" gibi önceki konuşmalara doğal biçimde döner.
import { getMeta, setMeta } from './db';
import { sessionDay } from './day';
import { chatJson } from './llm';
import type { TurnRecord } from './scenario';

export interface BuddyMemory {
  facts: string[]; // kısa İngilizce notlar: "Has a younger sister in Izmir."
  chats: { day: string; topic: string; summary: string }[]; // son sohbetler (en yeni başta)
}

export const MAX_FACTS = 14;
const MAX_CHATS = 5;

export async function getBuddy(): Promise<BuddyMemory> {
  return (await getMeta('buddy')) ?? { facts: [], chats: [] };
}

export async function saveBuddy(b: BuddyMemory) {
  await setMeta('buddy', b);
}

/** Sistem istemine eklenecek bölüm (hafıza boşsa boş). */
export function buddyPrompt(b: BuddyMemory, today = sessionDay()): string {
  if (!b.facts.length && !b.chats.length) return '';
  const ago = (d: string) => {
    const n = Math.round((new Date(today).getTime() - new Date(d).getTime()) / 86400000);
    return n <= 0 ? 'earlier today' : n === 1 ? 'yesterday' : `${n} days ago`;
  };
  return `

WHAT YOU REMEMBER ABOUT THE LEARNER (from earlier chats with you)
${b.facts.map((f) => `- ${f}`).join('\n')}
${b.chats.length ? `Recent chats:\n${b.chats.map((c) => `- ${ago(c.day)} (${c.topic}): ${c.summary}`).join('\n')}` : ''}
- Use this like a real friend would: once or twice in the chat, naturally refer back to something (e.g. ask how something went).
- Do not recite the list, do not mention notes or memory. Never invent memories that are not listed here.`;
}

/**
 * Sohbetten sonra hafızayı günceller: yeni öğrenilenler eklenir, değişenler düzeltilir,
 * en fazla MAX_FACTS not kalır. Hata olursa hafıza olduğu gibi kalır.
 */
export async function updateBuddy(topic: string, turns: TurnRecord[]): Promise<BuddyMemory> {
  const b = await getBuddy();
  const learner = turns.filter((t) => t.speaker === 'L');
  if (!learner.length) return b;
  const transcript = turns.map((t) => `${t.speaker === 'L' ? 'Learner' : 'Friend'}: ${t.text}`).join('\n');
  const prompt = `You keep short memory notes for an English-speaking friend who chats with a Turkish learner of English.

Current notes about the learner:
${b.facts.length ? b.facts.map((f) => `- ${f}`).join('\n') : '(none yet)'}

Today's chat (topic: ${topic}):
${transcript}

Update the notes:
- Add only personal facts the LEARNER said about themselves: family, work/study, city, hobbies, likes, plans with dates, worries, recent events.
- If a new fact replaces an old one (plan happened, changed job), rewrite or drop the old note.
- Each note: one short English sentence in third person ("Works as a nurse in Ankara."). Max ${MAX_FACTS} notes, most useful first.
- Never add facts the friend said, guesses, or anything about English mistakes.
- summary: one short English sentence about what you talked about today, including any open thread to ask about next time.

Return ONLY JSON: {"facts": ["..."], "summary": "..."}`;
  const r = await chatJson<{ facts?: string[]; summary?: string }>([{ role: 'user', content: prompt }], 'analysis', 500);
  const facts = Array.isArray(r.facts)
    ? r.facts
        .filter((f) => typeof f === 'string' && f.trim())
        .map((f) => f.trim().slice(0, 160))
        .slice(0, MAX_FACTS)
    : b.facts;
  const next: BuddyMemory = {
    facts,
    chats: r.summary ? [{ day: sessionDay(), topic, summary: r.summary.slice(0, 240) }, ...b.chats].slice(0, MAX_CHATS) : b.chats,
  };
  await saveBuddy(next);
  return next;
}
