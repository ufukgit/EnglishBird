// Telaffuz kampı ses grupları + anlatma/günlük yardımcıları (duraklama işaretleme, düzeltme temizleme, günlük sorusu).
import assert from 'node:assert/strict';
import { campItems, soundOf, SOUNDS } from '../src/lib/pronCamp';
import { cleanFixes, longestPause, markPauses } from '../src/lib/speechText';
import { promptFor, PROMPTS } from '../src/lib/diaryPrompts';

const v = (heard: string, ipa = '', correct = '') => ({ heard, ipa, correct });
assert.equal(soundOf('think', v('tink', '/θɪŋk/')), 'th');
assert.equal(soundOf('three', v('tree')), 'th');
assert.equal(soundOf('they', v('dey', '/ðeɪ/')), 'dh');
assert.equal(soundOf('mother', v('moder')), 'dh');
assert.equal(soundOf('west', v('vest')), 'wv');
assert.equal(soundOf('very', v('wery')), 'wv');
assert.equal(soundOf('asked', v('ask')), 'final');
assert.equal(soundOf('bag', v('bak')), 'final');
assert.equal(soundOf('sheep', v('ship', '/ʃiːp/')), 'ii');
assert.equal(soundOf('work', v('vork?', '/wɜːk/')), 'wv');
assert.equal(soundOf('bird', v('bord', '/bɜːd/')), 'er');
assert.equal(soundOf('friends', v('friend')), 'final');
assert.equal(soundOf('learn', v('lorn', '/lɜːn/')), 'er');
assert.equal(soundOf('banana', v('banana', '/bəˈnɑːnə/')), null);

const g = { sound: SOUNDS[0], count: 5, mine: ['thursday', 'healthy', 'thought'] };
const items = campItems(g, 3);
assert.equal(items.length, 8);
assert.deepEqual(items.slice(0, 3), ['thursday', 'healthy', 'thought']);
assert.equal(new Set(items).size, 8);
assert.ok(items.slice(6).every((s) => s.includes(' ')));

const words = [['So', 0, 0.3], ['the', 0.4, 0.5], ['man', 0.6, 0.9], ['was', 3.1, 3.3], ['angry', 3.4, 3.8]].map(([word, start, end]) => ({ word: word as string, start: start as number, end: end as number }));
assert.equal(markPauses({ transcript: 'x', words }), 'So the man [pause 2s] was angry');
assert.equal(markPauses({ transcript: ' plain text ' }), 'plain text');
assert.deepEqual(longestPause({ words }), { before: 'So the man', sec: 2.2 });
assert.equal(longestPause({ words: words.slice(0, 3) }), null);

assert.deepEqual(cleanFixes([{ quote: 'a', better: 'b' }, { quote: '', better: 'x' }, null, 'no', { quote: 'c', better: 'd', whyTr: 'w', kind: 'vocab' }, { quote: 'e', better: 'f' }, { quote: 'g', better: 'h' }]).length, 3);
assert.deepEqual(cleanFixes('nope'), []);

assert.notDeepEqual(promptFor('2026-12-04'), promptFor('2026-12-05'));
assert.deepEqual(promptFor('2026-12-04', PROMPTS.length), promptFor('2026-12-04'));
console.log('speech: ok');
