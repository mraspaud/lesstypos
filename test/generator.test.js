'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { wordsAtRanks, from } = require('./helpers/corpus');

// Functionality: the word generator mixes vocabulary around a continuous
// difficulty frontier with words carrying contexts that need practice, while
// keeping an unbiased random sample that is tagged and never influenced by
// targeting.

const FT = load();
const LIST = ('the of and to in is you that it he was for on are as with his they at be this have from or one had by word but not what all were we when your can said there use an each which she do how their if will up other about out many then them these so some her would make like him into time has look two more write go see number no way could people my than first water been call who oil its now find long down day did get come made may part ' +
  'strong street stream strange struggle structure instruction abstract string strike stripe destroy district ' +
  'good third think three those though bad old cold hold word mind kind hand land find end send').split(' ');
const corpus = () => FT.corpus.fromList(LIST);

test('the corpus finds carrier words for within-word and boundary contexts', () => {
  const c = corpus();
  const str = plain(c.containing('str').map((i) => c.words[i]));
  assert.ok(str.includes('strong') && str.includes('abstract') && str.includes('destroy'));
  const initial = plain(c.containing(' th').map((i) => c.words[i]));
  assert.ok(initial.includes('the') && !initial.includes('other'));
  const final = plain(c.containing('nd ').map((i) => c.words[i]));
  assert.ok(final.includes('and') && final.includes('kind'));
});

test('without targets: about 20% unbiased random words, the rest frontier words', () => {
  const g = FT.generator.create({ corpus: corpus(), seed: 1 });
  const out = g.next(1000, { frontier: 100, targets: [] });
  const share = out.filter((w) => w.source === 'random').length / out.length;
  assert.ok(share > 0.15 && share < 0.25, String(share));
  assert.ok(out.every((w) => w.source === 'random' || w.source === 'frontier'));
});

test('the frontier controls vocabulary rank with a small look-ahead', () => {
  const c = corpus();
  const g = FT.generator.create({ corpus: c, seed: 2 });
  const out = g.next(2000, { frontier: 40, targets: [] });
  const ranks = out.map((w) => c.rankOf(w.word));
  const beyond = ranks.filter((r) => r >= 40).length / ranks.length;
  assert.ok(beyond > 0.03 && beyond < 0.2, String(beyond));
  assert.ok(Math.max(...ranks) < 60);
});

test('target contexts appear in varied carrier words', () => {
  const g = FT.generator.create({ corpus: corpus(), seed: 3 });
  const out = g.next(600, { frontier: 100, targets: [{ key: 'str', priority: 1, stage: 'weak' }] });
  const t = out.filter((w) => w.source === 'target');
  const share = t.length / out.length;
  assert.ok(share > 0.2 && share < 0.4, String(share));
  assert.ok(t.every((w) => w.word.includes('str') && w.target === 'str'));
  assert.ok(new Set(t.map((w) => w.word)).size >= 6);
  // no word twice in a row, except a random-sample word, which is never redrawn
  // because of other words (the unbiased sample comes first)
  for (let i = 1; i < out.length; i++) if (out[i].word === out[i - 1].word) assert.equal(out[i].source, 'random');
});

test('a cross-word target produces a word pair forming the transition', () => {
  const g = FT.generator.create({ corpus: corpus(), seed: 4 });
  const out = g.next(300, { frontier: 100, targets: [{ key: 'd th', priority: 1, stage: 'weak' }] });
  let pairs = 0;
  for (let i = 0; i + 1 < out.length; i++) {
    if (out[i].target === 'd th' && out[i + 1].target === 'd th') {
      assert.ok(out[i].word.endsWith('d') && out[i + 1].word.startsWith('th'));
      pairs++; i++;
    }
  }
  assert.ok(pairs > 10);
});

test('a context has carrier words exactly when the generator can practise it', () => {
  const c = corpus();
  const practised = (key) => FT.generator.create({ corpus: c, seed: 5 })
    .next(200, { frontier: 100, targets: [{ key, priority: 1, stage: 'weak' }] }).some((w) => w.target === key);
  for (const key of ['str', ' th', 'nd ', 'd th', '?', 'zq', 'qx z', 'd zq', 'q']) {
    assert.equal(c.hasCarriers(key), practised(key), key);
  }
  assert.equal(c.hasCarriers('d th'), true);
  assert.equal(c.hasCarriers('qx z'), false);
});

test('due maintenance contexts are tagged as maintenance', () => {
  const g = FT.generator.create({ corpus: corpus(), seed: 5 });
  const out = g.next(500, { frontier: 100, targets: [{ key: 'old', priority: 0.2, stage: 'mastered', due: true }] });
  assert.ok(out.some((w) => w.source === 'maintenance' && w.word.includes('old')));
  assert.ok(!out.some((w) => w.source === 'target'));
});

test('the unbiased sample is identical with or without targeting, whatever the seed', () => {
  const randomWords = (seed, targets) => FT.generator.create({ corpus: corpus(), seed }).next(400, { frontier: 100, targets })
    .filter((w) => w.source === 'random').map((w) => w.word).slice(0, 50);
  for (let seed = 1; seed <= 60; seed++) {
    assert.deepEqual(plain(randomWords(seed, [{ key: 'str', priority: 1, stage: 'weak' }])), plain(randomWords(seed, [])), 'seed ' + seed);
  }
});

test('the bundled English list loads with ranks', () => {
  const c = FT.corpus.get('en');
  assert.ok(c.words.length >= 25000);
  assert.equal(c.words[0], 'the');
  assert.equal(c.rankOf('the'), 0);
});

test('with several targets, consecutive target words carry different sequences (interleaving)', () => {
  const g = FT.generator.create({ corpus: corpus(), seed: 8, shares: { random: 0, target: 1, maintenance: 0 } });
  const tg = [{ key: 'str', priority: 5, stage: 'weak' }, { key: 'nd', priority: 1, stage: 'weak' }, { key: 'old', priority: 1, stage: 'weak' }];
  const out = g.next(200, { frontier: 100, targets: tg }).filter((w) => w.source === 'target');
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].target, out[i - 1].target, 'at ' + i);
});

// Functionality: errors before slowness (user decision). The sequences with
// more errors (FT.stages' targets marked errors) get two thirds of the
// target words when slower ones are trained too, whatever their priorities,
// as far as interleaving allows; within each kind, the priority decides.
const sequence = (key, errors, priority) => ({ key, priority, stage: 'weak', errors });
const ND = sequence('nd', true, 1), OLD = sequence('old', true, 1);
const STR = sequence('str', false, 4), TH = sequence('th', false, 4), AND = sequence('and', false, 4);
const targetWords = (targets, seed) => FT.generator.create({ corpus: corpus(), seed, shares: { random: 0, target: 1, maintenance: 0 } })
  .next(1200, { frontier: 100, targets }).filter((w) => w.source === 'target');
const shareOf = (words, keys) => words.filter((w) => keys.includes(w.target)).length / words.length;

test('the sequences with more errors get most target words, even against slower ones of higher priority', () => {
  const share = shareOf(targetWords([ND, OLD, STR, TH], 9), ['nd', 'old']);
  assert.ok(Math.abs(share - 2 / 3) < 0.03, String(share));
});

test('a single sequence with more errors gets every other target word beside several slower ones', () => {
  const share = shareOf(targetWords([ND, STR, TH, AND], 11), ['nd']);
  assert.ok(Math.abs(share - 1 / 2) < 0.03, String(share));
});

test('a single slower sequence gets its third of the target words beside two with more errors', () => {
  const share = shareOf(targetWords([ND, OLD, STR], 12), ['str']);
  assert.ok(Math.abs(share - 1 / 3) < 0.03, String(share));
});

test('with sequences of both kinds, consecutive target words still carry different sequences', () => {
  const words = targetWords([ND, STR, TH], 10);
  for (let i = 1; i < words.length; i++) assert.notEqual(words[i].target, words[i - 1].target, 'at ' + i);
});

// Functionality: carriers come from near the vocabulary frontier (design
// choice, FT.corpus.reachNear: 1.2 times it, at least the 600 most common),
// as far as 8 carriers need, so a sequence is trained in words the typist
// knows rather than in rare ones, in varied words that come in no fixed order.
const STR_WORDS = ['strong', 'street', 'stream', 'strange', 'string', 'struggle', 'structure', 'instruction', 'abstract', 'strike', 'stripe',
  'destroy', 'district', 'strict', 'stroke', 'strand', 'strain', 'strap', 'straw'];
const carrierPicks = (placed, size, shares = { random: 0, target: 1, maintenance: 0 }) => {
  const c = FT.corpus.fromList(wordsAtRanks(placed, size));
  return FT.generator.create({ corpus: c, seed: 13, shares })
    .next(300, { frontier: 100, targets: [sequence('str', true, 1)] }).filter((w) => w.source === 'target').map((w) => c.rankOf(w.word));
};
const FIVE_NEAR = { ...from(100, STR_WORDS.slice(0, 5)), ...from(700, STR_WORDS.slice(5)) };

test('carriers come from near the frontier when 8 words there hold the sequence', () => {
  const ranks = carrierPicks({ ...from(100, STR_WORDS.slice(0, 8)), ...from(700, STR_WORDS.slice(8)) }, 3000);
  assert.ok(Math.max(...ranks) < 600, String(Math.max(...ranks)));
  assert.equal(new Set(ranks).size, 8);
});

test('with fewer than 8 near the frontier, carriers come from only as far as 8 of them need', () => {
  const ranks = carrierPicks({ ...from(100, STR_WORDS.slice(0, 2)), ...from(3500, STR_WORDS.slice(2, 8)), ...from(5000, STR_WORDS.slice(8)) }, 6000);
  assert.equal(Math.max(...ranks), 3505);
  assert.equal(new Set(ranks).size, 8);
});

test('a sequence with exactly 8 carriers in the whole list is trained in all of them', () => {
  const ranks = carrierPicks({ ...from(100, STR_WORDS.slice(0, 5)), ...from(4000, STR_WORDS.slice(5, 8)) }, 6000);
  assert.equal(new Set(ranks).size, 8);
});

test('a carrier never comes back within 4 picks of its sequence', () => {
  const picks = carrierPicks(FIVE_NEAR, 3000).slice(0, 40);
  picks.forEach((rank, i) => assert.ok(!picks.slice(Math.max(0, i - 4), i).includes(rank), 'pick ' + i));
});

test('carriers come in no fixed order', () => {
  const picks = carrierPicks(FIVE_NEAR, 3000).slice(0, 40);
  for (let period = 5; period <= 8; period++) {
    const same = picks.slice(period).filter((rank, i) => rank === picks[i]).length / (picks.length - period);
    assert.ok(same < 0.5, 'period ' + period + ': ' + same);
  }
});

test('a sequence with fewer than 8 carriers in the whole list is trained in all of them, the most common most often', () => {
  const ranks = carrierPicks({ 100: 'strong', 4000: 'street', 5000: 'stream', 5500: 'strange' }, 6000, { random: 0, target: 0.3, maintenance: 0 });
  assert.deepEqual([...new Set(ranks)].sort((a, b) => a - b), [100, 4000, 5000, 5500]);
  const share = ranks.filter((r) => r === 100).length / ranks.length;
  assert.ok(share > 0.5, String(share));
});

// Functionality: frontier words are not chosen for a target (they measure
// training, FT.effect, and difficulty), so they hold the trained sequences as
// often as the random sample does: avoiding recent carriers would push the
// trained sequences out of them.
test('frontier words hold the trained sequences as often as the random sample does', () => {
  const english = FT.corpus.get('en'), keys = ['str', 'oun', 'eal', 'ght', 'nt'];
  const holding = { random: [0, 0], frontier: [0, 0] };
  for (let seed = 1; seed <= 60; seed++) {
    FT.generator.create({ corpus: english, seed }).next(600, { frontier: 266, targets: keys.map((k) => sequence(k, true, 1)) }).forEach((w) => {
      const tally = holding[w.source];
      if (!tally) return;
      tally[1]++;
      if (keys.some((k) => (' ' + w.word + ' ').includes(k))) tally[0]++;
    });
  }
  const share = ([n, of]) => n / of;
  assert.ok(Math.abs(share(holding.frontier) / share(holding.random) - 1) < 0.08, JSON.stringify(holding));
});

// Functionality: about 20% of words are the random sample (product decision),
// also when targets span a word boundary and fill two words.
const randomShare = (shares, targets) => {
  let random = 0, all = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const words = FT.generator.create({ corpus: FT.corpus.get('en'), seed, shares }).next(600, { frontier: 400, targets });
    random += words.filter((w) => w.source === 'random').length; all += words.length;
  }
  return random / all;
};
const ACROSS_WORDS = [sequence('d th', true, 1), sequence('e a', false, 1), { key: 's t', priority: 1, stage: 'consolidating', due: true }];

test('with targets across word boundaries, about 20% of the words of targeted practice are the random sample', () => {
  const share = randomShare({ random: 0.2, target: 0.5, maintenance: 0.15 }, ACROSS_WORDS);
  assert.ok(Math.abs(share - 0.2) < 0.015, String(share));
});

test('with targets across word boundaries, about 20% of the words of relaxed practice are the random sample', () => {
  const share = randomShare({ random: 0.2, target: 0.3, maintenance: 0.1 }, ACROSS_WORDS);
  assert.ok(Math.abs(share - 0.2) < 0.015, String(share));
});

// Functionality: the random sample (about 20% of words, product decision)
// comes from its own random-number stream, so its words, in order, depend
// only on the seed and the frontier, whatever the trainer chooses for the
// other words. Pinned on the bundled English list: it guards that stream,
// not where the random words fall in the exercise nor their share.
test('the random sample of a targeted exercise is pinned word for word', () => {
  const english = FT.corpus.get('en');
  const td = FT.contrast.wordsFor(english, { expected: 't', actual: 'd', examples: [] }, { frontier: 266 });
  const targets = [sequence('str', true, 1), sequence('d th', false, 1), { key: 'ght', priority: 0.5, stage: 'mastered', due: true }];
  const words = FT.generator.create({ corpus: english, seed: 266, shares: { random: 0.2, target: 0.5, maintenance: 0.15 } })
    .next(400, { frontier: 266, targets, contrast: [td] });
  assert.deepEqual(plain(words.filter((w) => w.source === 'random').map((w) => w.word).slice(0, 30)), [
    'three', 'should', 'almost', 'next', 'while', 'making', 'every', 'support', 'live', 'car', 'had', 'because', 'doing', 'had', 'health',
    'part', 'without', 'house', 'much', 'often', 'him', 'air', 'find', 'four', 'during', 'times', 'end', "can't", 'other', 'what']);
});

// Functionality: words you stumble on (FT.words) are trained as words of
// their own in targeted practice: each at most 3 times an exercise, never
// within 3 words of itself, so always mixed with other words, and among the
// sequences' targets rather than in their place (design choices).
const TARGETED = { random: 0.2, target: 0.5, maintenance: 0.15 };
const word = (key, o = {}) => ({ key, kind: 'word', priority: 1, stage: 'weak', errors: true, ...o });
const THREE_WORDS = [word('beautiful'), word('because', { errors: false }), word('through', { stage: 'consolidating', due: true })];
const targetedWords = (seed, request, n = 400) =>
  FT.generator.create({ corpus: FT.corpus.get('en'), seed, shares: TARGETED }).next(n, { frontier: 266, targets: [], contrast: [], ...request });
const timesOf = (words, key) => words.filter((w) => w.target === key).length;
// The fewest words between two occurrences of the same word target.
function closestRepeat(words, key) {
  const at = words.map((w, i) => (w.word === key ? i : -1)).filter((i) => i >= 0);
  return Math.min(...at.slice(1).map((i, k) => i - at[k] - 1));
}

test('each word in training comes 3 times an exercise, never within 3 words of itself, among the sequences’ targets', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const words = targetedWords(seed, { targets: [sequence('str', true, 1), sequence('ght', false, 1)], words: THREE_WORDS });
    for (const t of THREE_WORDS) {
      assert.equal(timesOf(words, t.key), 3, seed + ' ' + t.key);
      assert.ok(closestRepeat(words, t.key) >= 3, seed + ' ' + t.key);
    }
    assert.ok(words.some((w) => w.target === 'str') && words.some((w) => w.target === 'ght'));
  }
});

test('beside sequences, the words in training take about a quarter of the target places until each has come 3 times', () => {
  let words = 0, places = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const all = targetedWords(seed, { targets: [sequence('str', true, 1), sequence('ght', false, 1)], words: THREE_WORDS });
    const targetPlaces = all.filter((w) => w.target);
    const lastWord = targetPlaces.map((w) => !!w.wordTarget).lastIndexOf(true);
    words += 9; places += lastWord + 1;
  }
  assert.ok(Math.abs(words / places - 0.25) < 0.05, String(words / places));
});

test('a word in training is a target word, marked as one; one due for its check, a check', () => {
  const words = targetedWords(1, { words: THREE_WORDS });
  assert.ok(words.filter((w) => w.target === 'beautiful').every((w) => w.wordTarget === true));
  assert.ok(words.filter((w) => w.target && !THREE_WORDS.some((t) => t.key === w.target)).every((w) => !w.wordTarget));
  assert.deepEqual(plain([...new Set(words.filter((w) => w.target === 'beautiful').map((w) => w.source))]), ['target']);
  assert.deepEqual(plain([...new Set(words.filter((w) => w.target === 'through').map((w) => w.source))]), ['maintenance']);
});

test('a pinned word comes in every target place, never within 3 words of itself', () => {
  const words = targetedWords(5, { words: [word('beautiful', { pinned: true })] });
  assert.ok(timesOf(words, 'beautiful') >= 60, String(timesOf(words, 'beautiful')));
  assert.ok(closestRepeat(words, 'beautiful') >= 3);
});

test('words in training leave the random sample as it was, word for word', () => {
  const randomOf = (words) => plain(words.filter((w) => w.source === 'random').map((w) => w.word).slice(0, 60));
  const targets = [sequence('str', true, 1)];
  assert.deepEqual(randomOf(targetedWords(266, { targets, words: THREE_WORDS })), randomOf(targetedWords(266, { targets })));
});
