'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { stream } = require('./helpers/typing');
const { typedTimes, background, recurringSlips } = require('./helpers/slips');

// Functionality: recurring substitutions (expected x typed as y), normalised by
// opportunities of x, shrunk toward chance for the pair, with contextual
// examples. Independent of the sequence-weakness model.

const FT = load();
// pairs: [target, typed]; macros: the multi-letter keys declared.
// confirms: false for typing whose slips confirm nothing (speed bursts).
function feed(subs, pairs, { session = 1, macros = [], confirms } = {}) {
  subs.ingest(pairs.map(([p, s]) => FT.align.analyzeWord(p + ' ', stream(s + ' '), { macros })), { exercise: 'relaxed', session, t: 0, confirms });
}
const pair = (subs, expected, actual) => subs.matrix({ minOpp: 1 }).find((r) => r.expected === expected && r.actual === actual);
const apart = (subs) => plain(subs.apart({ minOpp: 1 }).map((r) => [r.kind, r.expected, r.actual, r.count]));

test('substitution rate is count over opportunities of the expected character', () => {
  const s = FT.subs.create();
  feed(s, [['run', 'bun'], ['ran', 'ran'], ['red', 'red'], ['rot', 'rot']]);
  const row = pair(s, 'r', 'b');
  assert.equal(row.count, 1);
  assert.equal(row.opportunities, 4);
  assert.ok(Math.abs(row.observedRate - 0.25) < 1e-9);
});

test('corrected substitutions are counted and examples keep their context', () => {
  const s = FT.subs.create();
  feed(s, [['strong', 'stl<rong']]);
  const row = s.matrix({ minOpp: 1 }).find((r) => r.expected === 'r');
  assert.equal(row.actual, 'l');
  const ex = plain(row.examples[0]);
  assert.equal(ex.word, 'strong');
  assert.equal(ex.corrected, true);
  assert.equal(ex.context, 'st[r]ong');
  assert.equal(ex.exercise, 'relaxed');
});

test('shrinkage keeps a one-off from outranking a recurring pattern', () => {
  const s = FT.subs.create();
  const pairs = [['zap', 'xap']]; // z->x once in 1 opportunity
  for (let i = 0; i < 100; i++) pairs.push(i < 10 ? ['eat', 'iat'] : ['eat', 'eat']);
  feed(s, pairs);
  const m = s.matrix({ minOpp: 1 });
  assert.equal(m[0].expected, 'e');
  assert.equal(m[0].actual, 'i');
});

test('substitution statistics survive serialisation', () => {
  const s = FT.subs.create();
  feed(s, [['run', 'bun'], ['sun', 'nun']]);
  const s2 = FT.subs.create(JSON.parse(JSON.stringify(s.toJSON())));
  assert.deepEqual(plain(s2.matrix({ minOpp: 1 })), plain(s.matrix({ minOpp: 1 })));
  assert.deepEqual(plain(s2.premature({ minOpp: 1 })), plain(s.premature({ minOpp: 1 })));
});

// Functionality: swapped letters are reported as their own kind of slip, with
// the letter pair that was meant, how often it was swapped, and how often the
// pair came up.
test('swapped letters are counted per letter pair, not as substitutions', () => {
  const s = FT.subs.create();
  feed(s, [['people', 'poe<<eople'], ['people', 'people'], ['geo', 'goe'], ['form', 'form']]);
  const sw = s.swaps({ minOpp: 1 });
  assert.equal(sw.length, 1);
  assert.equal(sw[0].expected, 'eo');
  assert.equal(sw[0].actual, 'oe');
  assert.equal(sw[0].count, 2);
  assert.equal(sw[0].opportunities, 3);
  assert.deepEqual(plain(sw[0].examples.map((e) => e.context)), ['g[eo]', 'p[eo]ple']);
  assert.equal(s.matrix({ minOpp: 1 }).length, 0);
});

// Functionality: letters swapped around the letter between them ("vil" for
// "liv") are one swap of those three letters, never a finger confusion or a
// letter typed early.
const swapRows = (subs) => plain(subs.swaps({ minOpp: 1 }).map((r) => [r.expected, r.actual, r.count, r.opportunities]));
test('letters swapped around the letter between are a swap of the three letters, not slips', () => {
  const s = FT.subs.create();
  feed(s, [['living,', 'vil<<<living,'], ['olive', 'olive']]);
  assert.deepEqual(swapRows(s), [['liv', 'vil', 1, 2]]);
  assert.equal(pair(s, 'v', 'l'), undefined);
  assert.deepEqual(plain(s.premature({ minOpp: 1 })), []);
  assert.equal(plain(s.swaps({ minOpp: 1 })[0].examples[0]).context, '[liv]ing');
});

// The occurrences that could have been swapped around the letter between:
// two different one-letter presses with one press between them.
const aroundOpportunities = (subs) => Object.keys(subs.toJSON().pairOpp).filter((k) => Array.from(k).length > 2 && !/\s/.test(k)).sort();
test('with the th key declared, swaps around one press can happen only between one-letter presses', () => {
  const s = FT.subs.create();
  feed(s, [['bother', 'bother']], { macros: ['th'] });
  assert.deepEqual(aroundOpportunities(s), ['othe']);
});

test('the same letter on either side of the letter between is no opportunity for a swap', () => {
  const s = FT.subs.create();
  feed(s, [['eye', 'eye']]);
  assert.deepEqual(aroundOpportunities(s), []);
});

test('letters swapped around a declared th key are a swap across that key, left in the text or not', () => {
  const s = FT.subs.create();
  feed(s, [['other', 'e[th]or'], ['other', 'e[th]o<<<<other'], ['the', 'the']], { macros: ['th'] });
  assert.deepEqual(swapRows(s), [['othe', 'etho', 2, 2]]);
  assert.equal(s.matrix({ minOpp: 1 }).length, 0);
});

// Functionality: opportunities count per press of the intended key. A
// declared multi-letter key is a key of its own, so a th press is not an
// opportunity to type t, and a slip on it is a slip of the th key.
test('a press of a multi-letter key is not an opportunity for its letters', () => {
  const s = FT.subs.create();
  feed(s, [['tea', 'dea'], ['the', 'the'], ['then', 'then'], ['top', 'top']], { macros: ['th'] });
  const row = pair(s, 't', 'd');
  assert.equal(row.opportunities, 2);
  assert.equal(row.observedRate, 0.5);
});

test('a slip on a multi-letter key is counted once, for that key', () => {
  const s = FT.subs.create();
  feed(s, [['the', 'dhe'], ['this', 'this']], { macros: ['th'] });
  const row = pair(s, 'th', 'd');
  assert.equal(row.count, 1);
  assert.equal(row.opportunities, 2);
  assert.equal(plain(row.examples[0]).context, '[th]e ');
  assert.equal(pair(s, 't', 'd'), undefined);
});

// Functionality: the typed press decides what was typed for an intended key.
// A multi-letter press is one key, also on the typed side.
test('a multi-letter press typed for another key is one slip, typed as that key', () => {
  const s = FT.subs.create();
  feed(s, [['the', '[qu]e']], { macros: ['th', 'qu'] });
  assert.deepEqual(plain(s.matrix({ minOpp: 1 }).map((r) => [r.expected, r.actual, r.count])), [['th', 'qu', 1]]);
});

test('a th press where t was due is one slip of the t key, corrected or not', () => {
  for (const typed of ['[th]ea', '[th]<<tea']) {
    const s = FT.subs.create();
    feed(s, [['tea', typed]], { macros: ['th'] });
    assert.deepEqual(plain(s.matrix({ minOpp: 1 }).map((r) => [r.expected, r.actual, r.count, r.opportunities])), [['t', 'th', 1, 1]], typed);
  }
});

test('a press of the intended key itself, after a wrong one, is no slip of that key for itself', () => {
  const s = FT.subs.create();
  feed(s, [['thats', 't[th]a<<<hats']], { macros: ['th'] });
  assert.equal(pair(s, 'th', 'th'), undefined);
});

// Functionality: slips of capitals, of punctuation and other non-letters, and
// of the separators are classed apart from the finger confusions, in a group
// of their own that confirms nothing.
test('a letter in the wrong case is a case slip, apart from the finger confusions', () => {
  const s = FT.subs.create();
  feed(s, [['Sun', 'sun'], ['The', '[th]e'], ['The', 'the']], { macros: ['th'] });
  assert.deepEqual(apart(s), [['case', 'Th', 'th', 2], ['case', 'S', 's', 1]]);
  assert.equal(s.matrix({ minOpp: 1 }).length, 0);
});

test('slips of punctuation and other non-letters are classed apart', () => {
  const s = FT.subs.create();
  feed(s, [['end.', 'end,'], ["don't", 'don"t'], ['b2', 'b3']]);
  assert.deepEqual(apart(s).sort(), [['symbol', "'", '"', 1], ['symbol', '.', ',', 1], ['symbol', '2', '3', 1]]);
  assert.equal(s.matrix({ minOpp: 1 }).length, 0);
});

test('a separator typed for a letter is a separator slip, not a letter typed early', () => {
  const s = FT.subs.create();
  feed(s, [['sun', 's n']]);
  assert.deepEqual(apart(s), [['separator', 'u', ' ', 1]]);
  assert.equal(s.premature({ minOpp: 1 }).length, 0);
  assert.equal(s.matrix({ minOpp: 1 }).length, 0);
});

test('a separator swapped with a letter is two separator slips, never a swap', () => {
  const s = FT.subs.create();
  feed(s, [['ton', 't no<<<on']]);
  assert.deepEqual(swapRows(s), []);
  assert.deepEqual(apart(s).sort(), [['separator', ' ', 'o', 1], ['separator', 'o', ' ', 1]]);
  assert.deepEqual(Object.keys(s.toJSON().pairOpp).filter((k) => /\s/.test(k)), []);
});

// Functionality: a letter typed early (premature: it comes later in the word)
// is a sequencing error, reported apart from the finger confusions.
test('premature slips are reported apart from finger confusions', () => {
  const s = FT.subs.create();
  feed(s, [['sun', 'nun'], ['sit', 'nit'], ['sat', 'sat']]);
  const confusion = pair(s, 's', 'n');
  assert.equal(confusion.count, 1);
  assert.equal(confusion.examples.length, 1);
  assert.equal(plain(confusion.examples[0]).word, 'sit');
  const premature = s.premature({ minOpp: 1 });
  assert.equal(premature.length, 1);
  assert.equal(premature[0].expected, 's');
  assert.equal(premature[0].actual, 'n');
  assert.equal(premature[0].count, 1);
  assert.equal(premature[0].opportunities, 3);
  assert.equal(plain(premature[0].examples[0]).word, 'sun');
});

test('a pair slipped only prematurely is not a finger confusion', () => {
  const s = FT.subs.create();
  feed(s, [['sun', 'nun']]);
  assert.equal(pair(s, 's', 'n'), undefined);
});

// Functionality: a slip pair is confirmed like a sequence: credibly more often
// than chance for its two keys (the intended key's slip rate times the typed
// key's share of slips), by enough to matter, with 3 whole slips in 2
// separate sessions (user decision: replication), and only as a set whose
// posterior expected share of pairs that do not matter is at most 5%.
function feedSessions(subs, perSession) {
  perSession.forEach((pairs, i) => feed(subs, pairs, { session: i + 1 }));
}
const confirmed = (subs) => plain(subs.confirmedPairs().map((r) => r.expected + r.actual));
// z typed as x `slips` times in n.
const zap = (slips, n) => typedTimes(slips, 'zap', 'xap').concat(typedTimes(n - slips, 'zap', 'zap'));

test('slip pairs credibly more often than chance for their two keys, in 2 sessions, are confirmed', () => {
  const s = FT.subs.create();
  feedSessions(s, [recurringSlips(), recurringSlips()]);
  assert.deepEqual(confirmed(s), ['ei', 'ou']);
  const row = pair(s, 'e', 'i');
  assert.equal(row.confirmed, true);
  assert.ok(row.evidence.rate > 2 * row.evidence.chance);
});

test('a credible slip pair seen in one session only is not confirmed yet', () => {
  const s = FT.subs.create();
  feedSessions(s, [recurringSlips().concat(recurringSlips())]);
  assert.ok(pair(s, 'e', 'i').evidence.pAbove > 0.95);
  assert.deepEqual(confirmed(s), []);
});

test('slip pairs no more often than chance for their two keys are not confirmed', () => {
  const s = FT.subs.create();
  // e and a each slip to i and o alike
  const session = () => [].concat(...['he', 'ha'].map((w) => typedTimes(5, w, 'hi').concat(typedTimes(5, w, 'ho'), typedTimes(90, w, w))));
  feedSessions(s, [session(), session()]);
  assert.equal(s.matrix().length, 4);
  assert.deepEqual(confirmed(s), []);
});

test('a pair with fewer than 3 whole slips is not confirmed', () => {
  const s = FT.subs.create();
  const session = () => zap(1, 15).concat(recurringSlips());
  feedSessions(s, [session(), session()]);
  const row = pair(s, 'z', 'x');
  assert.ok(row.evidence.pAbove > 0.95);
  assert.equal(row.evidence.sessions, 2);
  assert.equal(row.confirmed, false);
  feed(s, [['zap', 'xap']], { session: 3 });
  assert.equal(pair(s, 'z', 'x').confirmed, true);
});

test('a session counts for a pair once it holds a whole slip of it', () => {
  const confirmedWith = (secondSession) => {
    const s = FT.subs.create();
    feedSessions(s, [typedTimes(6, 'ab', 'ac').concat(typedTimes(40, 'ab', 'ab'), background()), [secondSession].concat(typedTimes(40, 'ab', 'ab'), background())]);
    return pair(s, 'b', 'c').confirmed;
  };
  assert.equal(confirmedWith(['ab', 'bc']), false);   // half a slip: b typed as c in one of two alignments
  assert.equal(confirmedWith(['ab', 'ac']), true);
});

test('the page and the confirmed pairs share one minimum of opportunities', () => {
  const confirmedOf = (n) => {
    const s = FT.subs.create();
    feedSessions(s, [zap(2, n).concat(background()), zap(2, n).concat(background())]);
    return confirmed(s);
  };
  assert.deepEqual(confirmedOf(14), []);   // 28 presses of z
  assert.deepEqual(confirmedOf(15), ['zx']);
});

test('a slip pair credibly above chance by fewer points than it takes to matter is not confirmed', () => {
  const s = FT.subs.create();
  const session = () => typedTimes(15, 'e', 'i').concat(typedTimes(4985, 'e', 'e'), background());   // 0.3%, against chance at 0.2%
  feedSessions(s, [session(), session()]);
  const row = pair(s, 'e', 'i');
  assert.ok(row.evidence.pAbove > 0.95);
  assert.ok(row.evidence.rate < row.evidence.chance + FT.subs.MIN_EXCESS);
  assert.equal(row.confirmed, false);
});

test('a slip pair credibly above chance by less than 1.25 times it is not confirmed', () => {
  const s = FT.subs.create();
  const session = () => typedTimes(240, 'eat', 'iat').concat(typedTimes(760, 'eat', 'eat'), typedTimes(48, 'sun', 'sum'), typedTimes(200, 'sun', 'sun'));
  feedSessions(s, [session(), session()]);
  const row = pair(s, 'e', 'i');   // 24%, against chance at 20%
  assert.ok(row.evidence.pAbove > 0.95);
  assert.ok(row.evidence.rate >= row.evidence.chance + FT.subs.MIN_EXCESS);
  assert.ok(row.evidence.rate < FT.subs.MIN_RATIO * row.evidence.chance);
  assert.equal(row.confirmed, false);
  assert.deepEqual(confirmed(s), ['nm']);
});

test('confirmed pairs are a set whose mean probability of not mattering is at most 5%', () => {
  const s = FT.subs.create();
  const session = () => zap(1, 15).concat(background());
  feedSessions(s, [session(), session(), session()]);
  const rows = s.matrix({ minOpp: 1 });
  const confirmedRows = rows.filter((r) => r.confirmed);
  assert.ok(rows.filter((r) => r.evidence.candidate && !r.confirmed).length >= 5);   // each credible on its own
  assert.ok(confirmedRows.length >= 1);
  assert.ok(confirmedRows.reduce((sum, r) => sum + 1 - r.evidence.pMatters, 0) / confirmedRows.length <= 0.05);
});

test('slips classed apart are never confirmed', () => {
  const s = FT.subs.create();
  feedSessions(s, [typedTimes(10, 'Sun', 'sun'), typedTimes(10, 'Sun', 'sun')]);
  assert.equal(s.apart({ minOpp: 1 })[0].count, 20);
  assert.deepEqual(confirmed(s), []);
});

// Functionality: slips in speed bursts are counted, but confirm nothing
// (user decision).
test('slips typed in speed bursts are counted but confirm nothing', () => {
  const s = FT.subs.create();
  [1, 2].forEach((session) => feed(s, recurringSlips(), { session, confirms: false }));
  const row = pair(s, 'e', 'i');
  assert.equal(row.count, 20);
  assert.equal(row.opportunities, 364);
  assert.equal(row.confirmed, false);
  [3, 4].forEach((session) => feed(s, recurringSlips(), { session }));
  assert.equal(pair(s, 'e', 'i').confirmed, true);
});

test('slips typed in the words the caller names as no evidence are counted but confirm nothing, while the other words confirm', () => {
  const s = FT.subs.create(), typing = recurringSlips();
  const notEat = (i) => typing[i][0] !== 'eat';
  [1, 2].forEach((session) => feed(s, typing, { session, confirms: notEat }));
  assert.equal(pair(s, 'e', 'i').count, 20);
  assert.deepEqual(confirmed(s), ['ou']);
});

test('a pair needs 30 presses of its intended key in typing that confirms: presses in speed bursts do not make up the number', () => {
  // z typed as q 3 times in each of two sessions, among `correct` right ones; a key the background never presses
  const zq = (correct, burst) => {
    const s = FT.subs.create();
    [1, 2].forEach((session) => feed(s, background().concat(typedTimes(3, 'zap', 'qap'), typedTimes(correct, 'zap', 'zap')), { session }));
    feed(s, typedTimes(burst, 'zap', 'zap'), { session: 3, confirms: false });
    return pair(s, 'z', 'q');
  };
  const tipped = zq(8, 10);
  assert.ok(tipped.opportunities >= 30, String(tipped.opportunities));
  assert.equal(tipped.confirmed, false);
  assert.equal(zq(12, 0).confirmed, true);
});

test('loading stored statistics leaves the stored object untouched', () => {
  const stored = { opp: {}, pairs: {}, totalSubs: 0, totalOpp: 0 };
  FT.subs.create(stored);
  assert.deepEqual(Object.keys(stored).sort(), ['opp', 'pairs', 'totalOpp', 'totalSubs']);
});
