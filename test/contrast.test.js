'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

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

test('a pair with enough minimal pairs needs no other words', () => {
  const set = FT.contrast.wordsFor(english, confirmed('t', 'd', ['ou[t] ']));
  assert.ok(set.words.every((w) => w.partners.length > 0));
});

test('a slip of a capital finds the same words: the corpus is in lowercase', () => {
  assert.deepEqual(plain(FT.contrast.wordsFor(english, confirmed('T', 'D')).words), plain(FT.contrast.wordsFor(english, confirmed('t', 'd')).words));
});

// ---------- mixed into the exercise ----------
const TD = FT.contrast.wordsFor(english, confirmed('t', 'd')), LN = FT.contrast.wordsFor(english, confirmed('l', 'n'));
const SEQUENCES = [{ key: 'str', priority: 1, stage: 'weak' }, { key: 'ou', priority: 1, stage: 'weak' }];
function generated({ seed = 1, n = 2000, targets = SEQUENCES, contrast = [TD, LN], shares } = {}) {
  return plain(FT.generator.create({ corpus: english, seed, shares }).next(n, { frontier: 200, targets, contrast }));
}
const isContrast = (w) => !!w.contrast;
const setOf = (w) => [TD, LN].find((s) => s.intended === w.contrast.intended && s.typed === w.contrast.typed);

test('contrast words are target words for their pair, from the pair’s own words', () => {
  const out = generated(), contrast = out.filter(isContrast);
  assert.ok(contrast.length > 100, String(contrast.length));
  contrast.forEach((w) => {
    assert.equal(w.source, 'target');
    assert.ok(entry(setOf(w), w.word), w.word);
  });
  assert.ok(new Set(contrast.map((w) => w.word)).size >= 20);
});

test('contrast words are never in the random sample, which stays the same with or without them', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const random = (contrast) => generated({ seed, n: 400, contrast }).filter((w) => w.source === 'random').map((w) => w.word);
    assert.deepEqual(random([TD, LN]), random([]), 'seed ' + seed);
  }
  assert.ok(generated().filter((w) => w.source === 'random').every((w) => !w.contrast));
});

test('contrast words are mixed with the other targets and ordinary words', () => {
  const out = generated(), targets = out.filter((w) => w.source === 'target');
  const share = targets.filter(isContrast).length / targets.length;
  assert.ok(Math.abs(share - FT.generator.CONTRAST_OF_TARGETS) < 0.05, String(share));
  const runs = out.filter((w, i) => i > 0 && isContrast(w) && isContrast(out[i - 1])).length;
  assert.ok(runs / out.filter(isContrast).length < 0.25, String(runs));
});

test('without sequences to train, the target words are all contrast words', () => {
  const targets = generated({ targets: [] }).filter((w) => w.source === 'target');
  assert.ok(targets.length > 500 && targets.every(isContrast));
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
  const contrast = generated().filter(isContrast);
  const yWords = new Set([['t', 'd'], ['l', 'n']].flatMap(([y, x]) => english.minimalPairs(y, x, FT.contrast.RANKS).map((p) => p.word)));
  const switches = (key) => contrast.filter((w, i) => i > 0 && key(w) !== key(contrast[i - 1])).length / (contrast.length - 1);
  const side = switches((w) => yWords.has(w.word)), pair = switches((w) => w.contrast.intended);
  assert.ok(side > 0.3 && side < 0.7, 'y/x switches ' + side);
  assert.ok(pair > 0.3 && pair < 0.7, 'pair switches ' + pair);
});
