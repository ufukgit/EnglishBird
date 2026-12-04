import { addDays, lineRange, mergeParts, offlineQuestions, parseTime, parseTranscript, parseYouTube, pickDictation, SCENES, suggestScenes, type Clip } from '../src/lib/clips';

let fail = 0;
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) {
    fail++;
    console.log('FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b));
  }
};

// Bağlantılar
eq('youtu.be', parseYouTube('https://youtu.be/dQw4w9WgXcQ?si=abc&t=95'), { videoId: 'dQw4w9WgXcQ', t: 95 });
eq('watch', parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m20s'), { videoId: 'dQw4w9WgXcQ', t: 80 });
eq('mobile', parseYouTube('m.youtube.com/watch?v=dQw4w9WgXcQ'), { videoId: 'dQw4w9WgXcQ', t: null });
eq('shorts', parseYouTube('https://youtube.com/shorts/dQw4w9WgXcQ'), { videoId: 'dQw4w9WgXcQ', t: null });
eq('bare id', parseYouTube('dQw4w9WgXcQ'), { videoId: 'dQw4w9WgXcQ', t: null });
eq('not yt', parseYouTube('https://vimeo.com/123'), null);

// Zaman
eq('sec', parseTime('83'), 83);
eq('mm:ss', parseTime('1:23'), 83);
eq('h:mm:ss', parseTime('1:02:03'), 3723);
eq('1m23s', parseTime('1m23s'), 83);
eq('empty', parseTime(''), null);
eq('1.57 (iPhone sayı klavyesi)', parseTime('1.57'), 117);
eq('1,57', parseTime('1,57'), 117);
eq('0.5 → 0:05 (iki nokta gibi)', parseTime('0.5'), 5);
eq('1.02.03 → saat', parseTime('1.02.03'), 3723);
eq('yanlış', parseTime('abc'), null);
{
  const part = (t: number, cefr: 'B1' | 'B2', q: string) => ({
    title: 'T' + t, task: 'x', cefr, source: 'ai' as const, dictation: 0, vocab: { ['w' + t]: 'k' },
    lines: [{ t, s: 'A', text: 'I told you I was working late at the office' }, { t: t + 5, s: 'B', text: 'Sure you were' }],
    questions: [{ q: q + '1', options: ['a', 'b'] }, { q: q + '2', options: ['a', 'b'] }, { q: q + '3', options: ['a', 'b'] }],
  });
  const m = mergeParts([part(0, 'B1', 'p'), part(600, 'B2', 'r')], [{ t: 300, s: 'A', text: 'caption line' }]);
  eq('birleşik satırlar zamana göre', m.lines.map((l) => l.t), [0, 5, 300, 600, 605]);
  eq('birleşik sorular (parça başına 2)', m.questions.map((q) => q.q), ['p1', 'p2', 'r1', 'r2']);
  eq('birleşik seviye en zor', m.cefr, 'B2');
  eq('birleşik sözcükler', Object.keys(m.vocab), ['w0', 'w600']);
}

// Transkript: ayrı satır zaman damgası, baştaki zaman damgası, konuşmacı etiketi, efekt notları
const raw = `0:58
[music]
1:35
Where were you last night?
1:38 I told you, I was working late at the office.
1:42
JOEY: Working late? Your car was outside Monica's place.
1:47
Okay, fine. I was helping her move the couch.
4:00
This line is outside the range.`;
const lines = parseTranscript(raw, 95, 150);
eq('lines', lines.map((l) => [l.t, l.text]), [
  [95, 'Where were you last night?'],
  [98, 'I told you, I was working late at the office.'],
  [102, "Working late? Your car was outside Monica's place."],
  [107, 'Okay, fine. I was helping her move the couch.'],
]);
eq('speaker', lines[2].s, 'A');
eq('untimed', parseTranscript('Hello there my friend.\nHow are you doing today?', 0, 60).map((l) => l.t), [null, null]);

const d = pickDictation(lines);
eq('dictation 6-14 words', lines[d].text.split(' ').length >= 6 && lines[d].text.split(' ').length <= 14, true);
const qs = offlineQuestions(lines, d);
eq('questions', qs.length >= 2, true);
for (const q of qs) {
  const gap = q.q.match(/“(.+)”/)![1];
  eq('gap fits a line', lines.some((l) => l.text === gap.replace('___', q.options[0])), true);
  eq('distractors differ', new Set(q.options.map((o) => o.toLowerCase())).size, 3);
}

const clip = { start: 95, end: 150, lines } as unknown as Clip;
eq('lineRange', lineRange(clip, 1), [97.6, 102.3]);
eq('lineRange last', lineRange(clip, 3), [106.6, 113.3]);
eq('addDays', addDays('2026-12-30', 3), '2027-01-02');

// Sahne kataloğu: benzersiz kimlikler, her alanda en az 6, sayfalar bütün katalogu dolaşır, zayıf alan önde
eq('sahne kimlikleri benzersiz', new Set(SCENES.map((s) => s.id)).size, SCENES.length);
const perDomain: Record<string, number> = {};
SCENES.forEach((s) => (perDomain[s.domain] = (perDomain[s.domain] ?? 0) + 1));
eq('12 alan', Object.keys(perDomain).length, 12);
eq('her alanda ≥6 sahne', Object.values(perDomain).every((n) => n >= 6), true);
const seenScenes = new Set<string>();
for (let p = 0; p < Math.ceil(SCENES.length / 6); p++) suggestScenes('B1', 'health', 6, p).forEach((s) => seenScenes.add(s.id));
eq('sayfalarla bütün katalog', seenScenes.size, SCENES.length);
eq('zayıf alan önde', suggestScenes('B1', 'health')[0].domain, 'health');
eq('sayfa başına 6', suggestScenes('B1', undefined, 6, 3).length, 6);

if (fail) {
  console.log(`${fail} hata`);
  process.exit(1);
}
console.log('clips: ok');

