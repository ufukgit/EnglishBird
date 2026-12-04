// Akıcılık ölçümü: tur ölçüleri, konuşma özeti, metrikler.
import assert from 'node:assert/strict';
import { metrics, summarize, turnFluency } from '../src/lib/fluency';

const w = (pairs: [string, number, number][]) => pairs.map(([word, start, end]) => ({ word, start, end }));
// 6 kelime 2 sn'de, bir uzun duraklama (1,2 sn)
const t1 = turnFluency({ transcript: 'I went to the market yesterday', durationMs: 5000, words: w([['I', 0.5, 0.6], ['went', 0.6, 0.9], ['to', 0.9, 1.0], ['the', 1.0, 1.1], ['market', 2.3, 2.5], ['yesterday', 2.5, 3.0]]) });
assert.equal(t1.words, 6);
assert.equal(t1.pauses, 1);
assert.equal(Math.round(t1.spanMs), 2500);
// Zaman yok (Safari): duraklama ölçülmez, süre tahmin
const t2 = turnFluency({ transcript: 'Um, I think so, uh, yes', durationMs: 4000 });
assert.equal(t2.pauses, null);
assert.equal(t2.fillers, 2);
assert.equal(t2.spanMs, 2900);
const t3 = turnFluency({ transcript: 'Yes.', durationMs: 900, words: w([['Yes.', 0.2, 0.5]]) });

const r = summarize('chat', [{ help: 0, fl: t1 }, { help: 2, fl: t2 }, { help: 0, fl: t3 }])!;
assert.equal(r.turns, 3);
assert.equal(r.words, 6 + 6 + 1);
assert.equal(r.rateWords, 12); // "Yes." hıza girmez
assert.equal(r.helpTurns, 1);
assert.equal(r.longest, 6);
const m = metrics([r]);
assert.equal(m.wpm, Math.round(12 / ((2500 + 2900) / 60000)));
assert.equal(m.turnWords, 4.3);
assert.equal(m.pausesPer100, null); // ölçülen kelime < 20
assert.equal(Math.round(m.helpRate! * 100), 33);
assert.equal(summarize('chat', []), null);
assert.equal(metrics([]).wpm, null);
console.log('fluency: ok');
