// Kartlar: metinde kalıp/öbek bulma ve anahtar.
import assert from 'node:assert/strict';
import { cardKey, findInText } from '../src/lib/deck';

assert.equal(cardKey('  I’d rather… than…! '), "i'd rather than");
const names = (s: string) => findInText(s).map((m) => m.en);
console.log(names("I was wondering if you could help me move the couch."));
console.log(names("Honestly, I'd rather stay home than go out tonight."));
console.log(names('We ran out of milk, so I had to figure out something else.'));
console.log(names('It turns out the shop was closed.'));
assert.ok(names("I was wondering if you could help me move the couch.").includes('I was wondering if…'));
assert.ok(names("Honestly, I'd rather stay home than go out tonight.").some((n) => n.startsWith("I'd rather")));
assert.ok(names('It turns out the shop was closed.').some((n) => n.startsWith('It turns out')));
assert.deepEqual(names('Hello.'), []);
console.log('deck: ok');
