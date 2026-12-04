// Günün 1 dakikası soruları

/** Günlük konular (İngilizce soru + Türkçesi); güne göre sırayla döner. */
export const PROMPTS: [string, string][] = [
  ['How was your day today?', 'Bugün günün nasıldı?'],
  ['What did you eat today, and was it good?', 'Bugün ne yedin, güzel miydi?'],
  ['What was the best moment of your day?', 'Günün en güzel anı neydi?'],
  ['Did anything annoy you today? What happened?', 'Bugün seni sinirlendiren bir şey oldu mu?'],
  ['Who did you talk to today?', 'Bugün kimle konuştun?'],
  ['What are you planning to do tomorrow?', 'Yarın ne yapmayı planlıyorsun?'],
  ['Describe the place you are in right now.', 'Şu an bulunduğun yeri anlat.'],
  ['What did you do this morning?', 'Bu sabah ne yaptın?'],
  ['Tell me about something new you learned recently.', 'Son zamanlarda öğrendiğin yeni bir şeyi anlat.'],
  ['How are you feeling right now, and why?', 'Şu an nasıl hissediyorsun, neden?'],
  ['What is something you are looking forward to?', 'Dört gözle beklediğin bir şey ne?'],
  ['Tell me about a problem you solved this week.', 'Bu hafta çözdüğün bir sorunu anlat.'],
  ['What did you watch, read or listen to today?', 'Bugün ne izledin, okudun ya da dinledin?'],
  ['Describe your evening routine.', 'Akşam rutinini anlat.'],
  ['What would make tomorrow a great day?', 'Yarını harika bir gün ne yapar?'],
  ['Tell me about the weather today and how it affected you.', 'Bugünkü havayı ve seni nasıl etkilediğini anlat.'],
  ['What is something you did today that you are proud of?', 'Bugün gurur duyduğun bir şey yaptın mı?'],
  ['Did you buy anything today? Tell me about it.', 'Bugün bir şey aldın mı? Anlat.'],
  ['Describe someone you saw today.', 'Bugün gördüğün birini anlat.'],
  ['What is on your mind these days?', 'Bu aralar aklında ne var?'],
  ['Tell me about your work or studies today.', 'Bugünkü işini ya da dersini anlat.'],
  ['What did you do last weekend?', 'Geçen hafta sonu ne yaptın?'],
  ['If you had a free day tomorrow, what would you do?', 'Yarın boş bir günün olsa ne yapardın?'],
  ['What is a small thing that made you smile recently?', 'Son zamanlarda seni gülümseten küçük bir şey?'],
  ['Tell me about a conversation you had today.', 'Bugün yaptığın bir konuşmayı anlat.'],
  ['What did you cook or would you like to cook this week?', 'Bu hafta ne pişirdin ya da ne pişirmek isterdin?'],
  ['How did you get around today? Walk, bus, car?', 'Bugün nasıl bir yerden bir yere gittin?'],
  ['What is something you want to change in your routine?', 'Rutininde değiştirmek istediğin bir şey?'],
  ['Tell me about a mistake you made recently and what you learned.', 'Yakın zamanda yaptığın bir hatayı ve ne öğrendiğini anlat.'],
  ['What did you do to relax today?', 'Bugün rahatlamak için ne yaptın?'],
];

export const promptFor = (day: string, skip = 0): [string, string] => {
  const n = Math.floor(Date.parse(day) / 86400000) + skip;
  return PROMPTS[((n % PROMPTS.length) + PROMPTS.length) % PROMPTS.length];
};

