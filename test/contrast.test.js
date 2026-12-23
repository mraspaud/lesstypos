'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { wordsAtRanks, from } = require('./helpers/corpus');

// Functionality: contrast words for a confirmed slip pair (x typed where y
// was intended), inside targeted practice: minimal pairs from the corpus
// (same position, same neighbours), both members, mixed with the other words.
const FT = load();
const english = FT.corpus.get('en');

// ---------- minimal pairs from the corpus ----------
const pairsOf = (intended, typed) => plain(english.minimalPairs(intended, typed, FT.contrast.RANKS).map((p) => p.word + '/' + p.partner));

test('minimal pairs for d typed where t was due are common words that differ only there', () => {
  const found = pairsOf('t', 'd');
  ['to/do', 'town/down', 'foot/food', 'heat/head', 'hat/had', 'tie/die'].forEach((p) => assert.ok(found.includes(p), p + ' in ' + found.join(' ')));
});

test('minimal pairs for n typed where l was due are common words that differ only there', () => {
  const found = pairsOf('l', 'n');
  ['line/nine', 'light/night', 'lot/not', 'low/now', 'file/fine'].forEach((p) => assert.ok(found.includes(p), p + ' in ' + found.join(' ')));
});

test('both members of a minimal pair are common words, never obscure ones', () => {
  for (const [intended, typed] of [['t', 'd'], ['l', 'n']]) {
    english.minimalPairs(intended, typed, FT.contrast.RANKS).forEach((p) => {
      assert.ok(english.rankOf(p.word) < FT.contrast.RANKS && english.rankOf(p.partner) < FT.contrast.RANKS, p.word + '/' + p.partner);
    });
  }
  // names and abbreviations that a longer reach would take in
  ['chat/chad', 'tan/dan', 'hart/hard'].forEach((p) => assert.ok(!pairsOf('t', 'd').includes(p), p));
  ['til/tin', 'cal/can', 'walt/want'].forEach((p) => assert.ok(!pairsOf('l', 'n').includes(p), p));
});

test('a minimal pair keeps the position and the neighbours: one occurrence is replaced, the most common pairs first', () => {
  const c = FT.corpus.fromList(['the', 'tent', 'dent', 'tend', 'ten', 'den']);
  assert.deepEqual(plain(c.minimalPairs('t', 'd', 100)), [
    { word: 'tent', partner: 'dent', rank: 2 }, { word: 'tent', partner: 'tend', rank: 3 }, { word: 'ten', partner: 'den', rank: 5 }]);
});

// ---------- the words for a pair ----------
// A confirmed pair as FT.subs reports it: y intended (expected), x typed
// (actual), with the contexts of its slips (y in brackets).
const confirmed = (expected, actual, contexts = []) => ({ expected, actual, examples: contexts.map((context) => ({ context })) });
const entry = (set, word) => set.words.find((w) => w.word === word);

test('a pair’s contrast words hold both members of each minimal pair, each with its partner, so typing the x-word right counts too', () => {
  const set = FT.contrast.wordsFor(english, confirmed('t', 'd'));
  assert.deepEqual([set.intended, set.typed], ['t', 'd']);
  assert.deepEqual(plain(entry(set, 'to').partners), ['do']);
  assert.deepEqual(plain(entry(set, 'do').partners), ['to']);
  assert.deepEqual(plain(entry(set, 'died').partners).sort(), ['diet', 'tied']);
  assert.ok(set.words.every((w) => english.rankOf(w.word) < FT.contrast.RANKS));
});

test('with too few minimal pairs, the words holding y in the contexts of the slips fill in, the most common first', () => {
  const c = FT.corpus.fromList(['the', 'she', 'eat', 'east', 'tea', 'we', 'he', 'hw']);
  const set = FT.contrast.wordsFor(c, confirmed('e', 'w', ['th[e] ', 's[e]a', '[e]at ']));
  assert.deepEqual(plain(set.words.map((w) => w.word)), ['he', 'hw', 'the', 'she', 'eat', 'east']);
  assert.deepEqual(plain(entry(set, 'he').partners), ['hw']);
  assert.deepEqual(plain(entry(set, 'eat').partners), []);
});

// Minimal pairs for t and d at chosen ranks of a 3,000-word list.
const tdPairsAt = (placed) => FT.corpus.fromList(wordsAtRanks(placed, 3000));
const TD_PAIRS = ['ten', 'den', 'tin', 'din', 'tip', 'dip', 'tie', 'die', 'toe', 'doe', 'tug', 'dug', 'tab', 'dab', 'tear', 'dear', 'tusk', 'dusk', 'tell', 'dell',
  'tame', 'dame', 'tine', 'dine', 'tome', 'dome'];
const pairsFrom = (k, n) => TD_PAIRS.slice(2 * k, 2 * (k + n));
const maxRank = (set) => Math.max(...set.words.map((w) => w.rank));
test('contrast words come from the words up to 1.2 times the frontier, and at least the 600 most common', () => {
  const c = tdPairsAt({ ...from(500, pairsFrom(0, 6)), ...from(650, pairsFrom(6, 1)), ...from(1100, pairsFrom(7, 1)), ...from(1300, pairsFrom(8, 1)) });
  assert.equal(maxRank(FT.contrast.wordsFor(c, confirmed('t', 'd'), { frontier: 200 })), 511);
  assert.equal(maxRank(FT.contrast.wordsFor(c, confirmed('t', 'd'), { frontier: 1000 })), 1101);
  assert.equal(maxRank(FT.contrast.wordsFor(c, confirmed('t', 'd'), { frontier: 2000 })), 1301);
});

test('a minimal pair at the edge of that reach is beyond it', () => {
  const c = tdPairsAt({ ...from(100, pairsFrom(0, 6)), ...from(599, pairsFrom(12, 1)) });
  assert.equal(maxRank(FT.contrast.wordsFor(c, confirmed('t', 'd'), { frontier: 200 })), 111);
});

test('with fewer than 6 minimal pairs within that reach, it widens only as far as 6 of them need', () => {
  const c = tdPairsAt({ ...from(100, pairsFrom(0, 3)), ...from(1100, pairsFrom(3, 3)), ...from(2000, pairsFrom(6, 3)) });
  const set = FT.contrast.wordsFor(c, confirmed('t', 'd'), { frontier: 200 });
  assert.equal(maxRank(set), 1105);
  assert.ok(set.words.every((w) => w.partners.length > 0));
});

test('on the English list at a small vocabulary, a pair’s contrast words are its 6 most common minimal pairs', () => {
  const set = FT.contrast.wordsFor(english, confirmed('t', 'd'), { frontier: 200 });
  assert.equal(set.words.length, 12);
  assert.ok(set.words.every((w) => w.partners.length > 0));
});

test('with fewer than 6 minimal pairs, the words of the slip contexts fill in', () => {
  const c = FT.corpus.fromList(['the', 'tin', 'din', 'ten', 'den', 'to', 'do', 'tie', 'die', 'tip', 'dip', 'into', 'tea']);
  const words = plain(FT.contrast.wordsFor(c, confirmed('t', 'd', ['[t]ea '])).words.map((w) => w.word));
  assert.ok(words.includes('tea'), words.join(' '));
  assert.equal(FT.contrast.MIN_PAIRS, 6);
});

test('each context of a slip brings only its 5 most common words', () => {
  const c = FT.corpus.fromList(['the', 'eat', 'each', 'east', 'early', 'earth', 'easy', 'ear']);
  assert.deepEqual(plain(FT.contrast.wordsFor(c, confirmed('e', 'w', ['[e]at '])).words.map((w) => w.word)), ['eat', 'each', 'east', 'early', 'earth']);
});

test('a pair with enough minimal pairs needs no other words', () => {
  const set = FT.contrast.wordsFor(english, confirmed('t', 'd', ['ou[t] ']));
  assert.ok(set.words.every((w) => w.partners.length > 0));
});

// Every letter pair's contrast words, as the sweep below finds them.
const LETTERS = Array.from('abcdefghijklmnopqrstuvwxyz');
const everyLetterPair = () => LETTERS.flatMap((y) => LETTERS.filter((x) => x !== y).map((x) => [y, x]));
const contrastWordsOf = ([y, x]) => plain(FT.contrast.wordsFor(english, confirmed(y, x)).words.map((w) => w.word));

test('no letter pair’s contrast words are names, abbreviations, apostrophe forms or sensitive words', () => {
  const excluded = FT.data.contrastExclusions.en, listed = new Set(Object.values(excluded).flat());
  // the ones a review found among the minimal pairs, whatever the list says
  const found = ['don', 'bob', 'bush', 'san', 'ben', 'non', 'per', 'sub', 'ok', 'i', "i'd", "i'm", 'ass', 'sex', 'gay'];
  for (const pair of everyLetterPair()) {
    contrastWordsOf(pair).forEach((w) => {
      assert.ok(!w.includes("'"), w + ' for ' + pair);
      assert.ok(!listed.has(w) && !found.includes(w), w + ' for ' + pair);
    });
  }
  assert.deepEqual(Object.keys(excluded).sort(), ['abbreviations', 'names', 'sensitive']);
});

test('the words left out of contrast are among the most common words, where contrast words come from', () => {
  Object.values(FT.data.contrastExclusions.en).flat().forEach((w) => {
    const rank = english.rankOf(w);
    assert.ok(rank >= 0 && rank < FT.contrast.RANKS, w + ' at ' + rank);
  });
});

test('words left out of contrast are left out of the words of the slip contexts too', () => {
  const c = FT.corpus.fromList(['bob', 'job', 'jobs'], null, 'en');
  assert.deepEqual(plain(FT.contrast.wordsFor(c, confirmed('o', 'u', ['b[o]b'])).words.map((w) => w.word)), []);
});

test('names and two spellings of one word are never contrast words', () => {
  const words = plain(FT.contrast.wordsFor(english, confirmed('s', 'c')).words.map((w) => w.word));
  ['some', 'come', 'same', 'came', 'sell', 'cell'].forEach((w) => assert.ok(words.includes(w), w));
  ['san', 'defense', 'defence'].forEach((w) => assert.ok(!words.includes(w), w));
  const z = plain(FT.contrast.wordsFor(FT.corpus.fromList(['realise', 'realize', 'sip', 'zip', 'sap', 'zap']), confirmed('s', 'z')).words.map((w) => w.word));
  assert.deepEqual(z, ['sip', 'zip', 'sap', 'zap']);
  const n = plain(FT.contrast.wordsFor(english, confirmed('t', 'n')).words.map((w) => w.word));
  ['ben', 'san'].forEach((w) => assert.ok(!n.includes(w), w));
});

test('the two-spellings rule holds only between s and z or s and c: rise/wise and experienced/experiences are real minimal pairs', () => {
  const wordsOf = (list, y, x) => plain(FT.contrast.wordsFor(FT.corpus.fromList(list), confirmed(y, x)).words.map((w) => w.word));
  assert.deepEqual(wordsOf(['rise', 'wise'], 'r', 'w'), ['rise', 'wise']);
  assert.deepEqual(wordsOf(['experienced', 'experiences'], 'd', 's'), ['experienced', 'experiences']);
  assert.deepEqual(wordsOf(['licence', 'license'], 'c', 's'), []);
});

test('a slip of a capital finds the same words: the corpus is in lowercase', () => {
  assert.deepEqual(plain(FT.contrast.wordsFor(english, confirmed('T', 'D')).words), plain(FT.contrast.wordsFor(english, confirmed('t', 'd')).words));
});

// ---------- mixed into the exercise ----------
const TD = FT.contrast.wordsFor(english, confirmed('t', 'd')), LN = FT.contrast.wordsFor(english, confirmed('l', 'n'));
const SEQUENCES = [{ key: 'str', priority: 1, stage: 'weak' }, { key: 'ou', priority: 1, stage: 'weak' }];
// One exercise's words (FT.exercises makes 400 at first), or the words of
// several exercises, one after the other.
function generated({ seed = 1, n = 400, targets = SEQUENCES, contrast = [TD, LN], shares } = {}) {
  return plain(FT.generator.create({ corpus: english, seed, shares }).next(n, { frontier: 200, targets, contrast }));
}
const exercises = (opts = {}) => [1, 2, 3, 4, 5].flatMap((seed) => generated({ ...opts, seed }));
const isContrast = (w) => !!w.contrast;
const setOf = (w) => [TD, LN].find((s) => s.intended === w.contrast.intended && s.typed === w.contrast.typed);

test('contrast words are target words for their pair, from the pair’s own words', () => {
  const out = exercises(), contrast = out.filter(isContrast);
  assert.ok(contrast.length > 100, String(contrast.length));
  contrast.forEach((w) => {
    assert.equal(w.source, 'target');
    assert.ok(entry(setOf(w), w.word), w.word);
  });
  assert.ok(new Set(contrast.map((w) => w.word)).size >= 20);
});

test('the pairs come in proportion to how many contrast words each has', () => {
  const contrast = exercises({ targets: [] }).filter(isContrast);
  const share = contrast.filter((w) => setOf(w) === LN).length / contrast.length, expected = LN.words.length / (LN.words.length + TD.words.length);
  assert.ok(Math.abs(share - expected) < 0.05, share + ' against ' + expected);
});

// Design choice: a word comes as a contrast word at most max(3, ceil(words /
// 100)) times in an exercise's first `words` words, so a pair with few
// minimal pairs near the frontier keeps its words, more often, in a longer
// exercise rather than reaching for rarer ones.
const repeatsAllowed = (words) => Math.max(3, Math.ceil(words / 100));
const countsIn = (words) => words.filter(isContrast).reduce((counts, w) => Object.assign(counts, { [w.word]: (counts[w.word] || 0) + 1 }), {});
const SIX_NEAR = FT.contrast.wordsFor(tdPairsAt(from(100, pairsFrom(0, 6))), confirmed('t', 'd'), { frontier: 200 });

test('the times a word may come as a contrast word grow with the exercise: 3, then one more every 100 words', () => {
  const out = generated({ targets: [], contrast: [SIX_NEAR], n: 1000, shares: { random: 0.2, target: 0.5, maintenance: 0 } });
  for (let words = 100; words <= 1000; words += 100) {
    const counts = countsIn(out.slice(0, words));
    assert.ok(Object.values(counts).every((n) => n <= repeatsAllowed(words)), words + ' words: ' + JSON.stringify(counts));
  }
  assert.ok(Math.max(...Object.values(countsIn(out))) > 3);
});

test('a 400-word exercise can give a pair with 6 minimal pairs up to 48 contrast words, all within its reach', () => {
  const contrast = generated({ targets: [], contrast: [SIX_NEAR], shares: { random: 0, target: 1, maintenance: 0 } }).slice(0, 400).filter(isContrast);
  assert.ok(contrast.length > 36 && contrast.length <= 48, String(contrast.length));
  assert.ok(contrast.every((w) => SIX_NEAR.words.some((c) => c.word === w.word)));
});

test('contrast words are never in the random sample, which stays the same with or without them', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const random = (contrast) => generated({ seed, contrast }).filter((w) => w.source === 'random').map((w) => w.word);
    assert.deepEqual(random([TD, LN]), random([]), 'seed ' + seed);
  }
  assert.ok(exercises().filter((w) => w.source === 'random').every((w) => !w.contrast));
});

test('contrast words are mixed with the other targets and ordinary words', () => {
  const out = exercises(), targets = out.filter((w) => w.source === 'target');
  const share = targets.filter(isContrast).length / targets.length;
  assert.ok(Math.abs(share - FT.generator.CONTRAST_OF_TARGETS) < 0.05, String(share));
  const runs = out.filter((w, i) => i > 0 && isContrast(w) && isContrast(out[i - 1])).length;
  assert.ok(runs / out.filter(isContrast).length < 0.25, String(runs));
});

test('without sequences to train, the target words are all contrast words', () => {
  const targets = exercises({ targets: [] }).filter((w) => w.source === 'target');
  assert.ok(targets.length > 500 && targets.every(isContrast));
});

test('a contrast slot with no word free to come goes to the sequences in training', () => {
  const few = { intended: 't', typed: 'd', words: [{ word: 'to', partners: ['do'], rank: 1 }, { word: 'do', partners: ['to'], rank: 48 }] };
  const out = generated({ contrast: [few], shares: { random: 0, target: 1, maintenance: 0 } });
  assert.ok(out.some(isContrast));
  assert.deepEqual(out.filter((w) => w.source !== 'target'), []);
});

test('a target across a word boundary still comes as its two carrier words beside the contrast words, neither marked as the other', () => {
  const out = generated({ targets: [{ key: 'e t', priority: 1, stage: 'weak' }] });
  assert.ok(out.some(isContrast) && out.some((w) => w.target === 'e t'));
  for (let i = 0; i < out.length; i++) {
    if (isContrast(out[i])) assert.equal(out[i].target, undefined, out[i].word);
    if (out[i].target !== 'e t') continue;
    const [end, start] = [out[i], out[i + 1]];
    assert.ok(end.word.endsWith('e') && start.target === 'e t' && start.word.startsWith('t') && !end.contrast && !start.contrast, JSON.stringify([end, start]));
    i++;
  }
});

test('a contrast word never comes back, nor its partner, within the words just before it', () => {
  const N = FT.generator.CONTRAST_SPACING;
  for (const contrast of [[TD, LN], [TD]]) {
    const out = generated({ contrast, targets: [], shares: { random: 0.2, target: 0.6, maintenance: 0 } });
    out.forEach((w, i) => {
      if (!isContrast(w)) return;
      const before = out.slice(Math.max(0, i - N), i).map((x) => x.word);
      assert.ok(!before.includes(w.word), w.word + ' at ' + i);
      entry(setOf(w), w.word).partners.forEach((p) => assert.ok(!before.includes(p), p + ' before ' + w.word + ' at ' + i));
    });
  }
});

test('no predictable alternation: the next contrast word holds y or x as it comes, and the pairs take turns at random', () => {
  const contrast = exercises().filter(isContrast);
  const yWords = new Set([['t', 'd'], ['l', 'n']].flatMap(([y, x]) => english.minimalPairs(y, x, FT.contrast.RANKS).map((p) => p.word)));
  const switches = (key) => contrast.filter((w, i) => i > 0 && key(w) !== key(contrast[i - 1])).length / (contrast.length - 1);
  const side = switches((w) => yWords.has(w.word)), pair = switches((w) => w.contrast.intended);
  assert.ok(side > 0.3 && side < 0.7, 'y/x switches ' + side);
  assert.ok(pair > 0.3 && pair < 0.7, 'pair switches ' + pair);
});

// ---------- in targeted practice ----------
// Two days of typing that confirm c typed for s, a pair the waiting list
// trains at once, and u for o, one it draws to wait (test/helpers/slips.js).
const { typeCorrectly } = require('./helpers/typing');
const { recurring, finishTyped } = require('./helpers/slips');
const DAY = 864e5, START = Date.UTC(2026, 0, 1);
const TRAINED = FT.effect.itemKey.pair('s', 'c'), WAITING = FT.effect.itemKey.pair('o', 'u');
const typeRecurringSlips = (tr, t0) => finishTyped(FT, tr, recurring([['sat', 'cat'], ['dog', 'dug']]), 'relaxed', t0).raw;
// A trainer with both pairs confirmed on the second day, on `today` (days
// after the first); rebuilt from exercises stamped with `waitingList`, if given.
function withConfirmedPairs({ today = 2, waitingList = null } = {}) {
  const now = () => START + today * DAY;
  const tr = FT.trainer.create({ seed: 4, now });
  const raws = [0, 1].map((d) => typeRecurringSlips(tr, START + d * DAY));
  if (waitingList == null) return tr;
  return FT.trainer.rebuild(raws.map((r) => ({ ...r, waitingList })), { seed: 4, now });
}
const pairNames = (list) => plain(list.map((p) => p.intended + p.typed)).sort();
const contrastIn = (ex) => plain(ex.words.filter((w) => w.contrast));

test('the waiting list trains c for s at once and draws u for o to wait', () => {
  assert.deepEqual([FT.effect.waits(TRAINED), FT.effect.waits(WAITING)], [false, true]);
  assert.deepEqual(plain(withConfirmedPairs().confirmedPairs().map((r) => r.expected + r.actual)).sort(), ['ou', 'sc']);
});

test('targeted practice includes contrast words for each confirmed slip pair in training, and says which pairs', () => {
  const ex = withConfirmedPairs().newExercise({ type: 'targeted' });
  assert.deepEqual(pairNames(ex.contrast), ['sc']);
  assert.ok(contrastIn(ex).length > 0);
  contrastIn(ex).forEach((w) => {
    assert.equal(w.source, 'target');
    assert.deepEqual(w.contrast, { intended: 's', typed: 'c' });
  });
  assert.equal(ex.noTargets, false);
});

test('targeted practice takes its contrast words within the reach of the vocabulary', () => {
  const ctx = (frontier) => ({ corpus: english, frontier, nextSeed: () => 1, trainingTargets: () => [], contrastPairs: () => [confirmed('t', 'd')], wordTargets: () => [] });
  const highestRank = (frontier) => Math.max(...contrastIn(FT.exercises.build(ctx(frontier), { type: 'targeted' })).map((w) => english.rankOf(w.word)));
  const reachAt200 = maxRank(FT.contrast.wordsFor(english, confirmed('t', 'd'), { frontier: 200 }));
  assert.ok(highestRank(200) <= reachAt200, String(highestRank(200)));
  assert.ok(highestRank(2000) > reachAt200, String(highestRank(2000)));
});

// A trainer with a slip pair confirmed both in capitals and in lowercase
// (y typed as x), on the third day.
function withCaseVariants(y, x) {
  const tr = FT.trainer.create({ seed: 4, now: () => START + 2 * DAY });
  const typing = recurring([[y.toUpperCase() + 'ip', x.toUpperCase() + 'ip'], [y + 'ip', x + 'ip']]);
  [0, 1].forEach((d) => finishTyped(FT, tr, typing, 'relaxed', START + d * DAY));
  assert.deepEqual(plain(tr.confirmedPairs().map((r) => r.expected + r.actual)).sort(), [(y + x).toUpperCase(), y + x].sort());
  return tr;
}

test('a slip pair confirmed in capitals and in lowercase is one contrast pair, with one set of words, named once on the card', () => {
  assert.deepEqual([FT.effect.waits(FT.effect.itemKey.pair('s', 'c')), FT.effect.waits(FT.effect.itemKey.pair('S', 'C'))], [false, false]);
  const ex = withCaseVariants('s', 'c').newExercise({ type: 'targeted' });
  assert.deepEqual(plain(ex.contrast), [{ intended: 's', typed: 'c' }]);
  assert.equal(FT.exercises.instructions('targeted', {}, ex).counts.split('s from c').length, 2);
});

test('a waiting slip pair gets no contrast words, even when its variant in capitals trains', () => {
  assert.deepEqual([FT.effect.waits(FT.effect.itemKey.pair('t', 'd')), FT.effect.waits(FT.effect.itemKey.pair('T', 'D'))], [true, false]);
  const ex = withCaseVariants('t', 'd').newExercise({ type: 'targeted' });
  assert.deepEqual(contrastIn(ex), []);
  assert.deepEqual(plain(ex.contrast), []);
});

test('contrast words come in targeted practice only: not in relaxed practice, the warm-up or an exercise of sequences you chose', () => {
  const tr = withConfirmedPairs();
  for (const o of [{ type: 'relaxed' }, { type: 'warmup' }, { type: 'bursts' }, { type: 'targeted', pinned: ['th'] }]) {
    const ex = tr.newExercise(o);
    assert.deepEqual(contrastIn(ex), [], JSON.stringify(o));
    assert.deepEqual(plain(ex.contrast || []), [], JSON.stringify(o));
  }
});

test('a slip pair waiting its turn gets no contrast words until its wait is over', () => {
  assert.deepEqual(pairNames(withConfirmedPairs({ today: FT.effect.WAITING_DAYS }).newExercise({ type: 'targeted' }).contrast), ['sc']);
  assert.deepEqual(pairNames(withConfirmedPairs({ today: 1 + FT.effect.WAITING_DAYS }).newExercise({ type: 'targeted' }).contrast), ['ou', 'sc']);
});

test('a pair confirmed before slip pairs joined the waiting list gets contrast words, whatever the draw would say', () => {
  const before = withConfirmedPairs({ waitingList: FT.effect.JOINED.pair - 1 });
  assert.deepEqual(plain(Object.values(before.profile().effect.items).filter((i) => i.kind === 'pair')), []);
  assert.deepEqual(pairNames(before.newExercise({ type: 'targeted' }).contrast), ['ou', 'sc']);
});

test('a typed contrast word keeps its pair in the raw record', () => {
  const tr = withConfirmedPairs(), ex = tr.newExercise({ type: 'targeted' });
  const { words } = typeCorrectly(FT, ex.words.slice(0, 80));
  const raw = tr.finish({ type: 'targeted', startedAt: START + 2 * DAY, durationMs: 60e3, words, keys: [] }).raw;
  const kept = raw.words.filter((w) => w.meta.contrast);
  assert.ok(kept.length > 0);
  kept.forEach((w) => assert.deepEqual(plain(w.meta), { source: 'target', contrast: { intended: 's', typed: 'c' } }));
});

test('a slip pair’s practice is its intended key in its own contrast words: none for a waiting pair whose key fills the sequence carriers', () => {
  const tr = withConfirmedPairs();
  const carriers = Array.from({ length: 30 }, () => ({ word: 'out', source: 'target', target: 'ou' }));
  const contrast = Array.from({ length: 10 }, () => ({ word: 'sell', source: 'target', contrast: { intended: 's', typed: 'c' } }));
  const { words } = typeCorrectly(FT, carriers.concat(contrast));
  tr.finish({ type: 'targeted', startedAt: START + 2 * DAY, durationMs: 60e3, words, keys: [] });
  const practice = (key) => tr.profile().effect.items[key].practice;
  assert.deepEqual([practice(TRAINED), practice(WAITING)], [10, 0]);
});

test('slips in contrast words show among the pair’s examples, but its slip contexts come only from typing that confirms', () => {
  const tr = withConfirmedPairs(), sc = { source: 'target', contrast: { intended: 's', typed: 'c' } };
  finishTyped(FT, tr, Array.from({ length: 30 }, () => ['sell', 'cell']), 'targeted', START + 2 * DAY, sc);
  const shown = tr.substitutions().find((r) => r.expected + r.actual === 'sc').examples.map((e) => e.word);
  assert.ok(shown.includes('sell'), shown.join(' '));
  const contexts = tr.contrastPairs().find((p) => p.expected + p.actual === 'sc').examples.map((e) => e.word);
  assert.ok(contexts.length > 0 && contexts.every((w) => w === 'sat'), contexts.join(' '));
});

test('a rebuild draws the same slip pairs to wait and gives targeted practice the same contrast words', () => {
  const now = () => START + 2 * DAY, tr = FT.trainer.create({ seed: 4, now });
  const raws = [0, 1].map((d) => typeRecurringSlips(tr, START + d * DAY));
  const ex = tr.newExercise({ type: 'targeted' }), { words } = typeCorrectly(FT, ex.words.slice(0, 80));
  raws.push(tr.finish({ type: 'targeted', startedAt: START + 2 * DAY, durationMs: 60e3, words, keys: [] }).raw);
  const rebuild = () => FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 4, now }), rebuilt = rebuild();
  assert.deepEqual(plain(rebuilt.profile().effect), plain(tr.profile().effect));
  assert.deepEqual(plain(rebuilt.contrastPairs()), plain(tr.contrastPairs()));
  assert.deepEqual(plain(rebuilt.newExercise({ type: 'targeted' }).contrast), plain(tr.newExercise({ type: 'targeted' }).contrast));
  // the words of an exercise follow from the exercises made before it (FT.trainer's seeds)
  assert.deepEqual(plain(rebuild().newExercise({ type: 'targeted' }).words), plain(rebuild().newExercise({ type: 'targeted' }).words));
});
