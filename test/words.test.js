'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { near } = require('./helpers/assert');

// Functionality: words you stumble on. A word is judged against what its
// letter sequences predict (FT.words), so a word can be flagged when its
// difficulty is spread over sequences none of which stands out alone.

const FT = load();

// Timing records (FT.timing.extract's shape) of words typed one after the
// other, each followed by a space. keystroke(word, pos) → { err, logRatio }
// for its letters; clean and on time otherwise.
function typedRecords(words, keystroke = () => ({})) {
  const records = [];
  let text = '';
  words.forEach((word, wordIndex) => {
    Array.from(word + ' ').forEach((ch, pos) => {
      const k = pos < word.length ? keystroke(word, pos) : {};
      const err = k.err || 0;
      records.push({ ch, ctx: text.slice(-3), word, wordIndex, pos, t: 1000 + records.length * 100, err, clean: !err,
        logRatio: err ? undefined : k.logRatio || 0, wordInitial: pos === 0 });
      text += ch;
    });
  });
  return records;
}
const everyWord = () => true;

test('a word is known case-folded, without the punctuation around it, and only with 4 letters or more', () => {
  assert.equal(FT.words.keyOf('Beautiful,'), 'beautiful');
  assert.equal(FT.words.keyOf('“Can’t'), 'can’t');
  assert.equal(FT.words.keyOf('(well-known)'), 'well-known');
  assert.equal(FT.words.keyOf('The'), null);
  assert.equal(FT.words.keyOf('...'), null);
});

test('each occurrence of a word holds the keystrokes of its letters, not its separator nor its punctuation', () => {
  const found = plain(FT.words.occurrences(typedRecords(['Water,', 'the', 'water']), everyWord));
  assert.deepEqual(found.map((o) => [o.key, o.letters.map((r) => r.ch).join('')]), [['water', 'Water'], ['water', 'water']]);
});

test('a word not counted (skipped) has no occurrence, nor does a letter never typed', () => {
  const records = typedRecords(['house', 'mouse']);
  records[2].t = null;
  const found = plain(FT.words.occurrences(records, (wordIndex) => wordIndex === 0));
  assert.deepEqual(found.map((o) => o.letters.map((r) => r.ch).join('')), ['hose']);
});

// Functionality: the expected cost of an occurrence, from the sequence
// model's judgement of each keystroke's contexts (FT.judgement): the chance
// of a first-try error somewhere in the word, and the time of each clean
// keystroke against its context's.
// A judgement of these contexts, each { mu, errorRate, latN }, the rest
// untimed; typed: how many keystrokes each context holds in all (raw).
function judged(contexts, { typed = {}, globalRate = 0.02 } = {}) {
  const all = Object.fromEntries(Object.entries(contexts).map(([key, c]) => [key, { key, latN: 100, ...c }]));
  return { evaluation: { get: (k) => all[k], global: { rate: globalRate } }, rawCount: (k) => typed[k] ?? 1000 };
}
// The cost of a word typed after "the" (too short to be judged itself).
const costOf = (words, keystroke, { evaluation, rawCount }, ownCount = 0) => {
  const [occurrence] = FT.words.occurrences(typedRecords(['the', ...words], keystroke), everyWord);
  return plain(FT.words.cost(occurrence.letters, FT.words.predictor(evaluation, { minN: 8, rawCount }), ownCount));
};

test('an occurrence is expected to hold an error with the chance that any of its keystrokes slips', () => {
  const model = judged({ ' w': { errorRate: 0.1 }, wa: { errorRate: 0.2 }, at: { errorRate: 0.1 }, te: { errorRate: 0.1 }, er: { errorRate: 0.1 } });
  const cost = costOf(['water'], () => ({}), model);
  near(cost.expectedError, 1 - 0.9 * 0.8 * 0.9 * 0.9 * 0.9);
  assert.equal(cost.error, 0);
});

test('an occurrence with errors counts one error, however many of its keystrokes slipped', () => {
  const model = judged({});
  assert.equal(costOf(['water'], (w, pos) => ({ err: pos > 2 ? 1 : 0 }), model).error, 1);
});

test('each clean keystroke is timed against its context: its log time ratio less the context’s', () => {
  const model = judged({ ' w': { mu: 0.1 }, wa: { mu: -0.2 }, at: { mu: 0 }, te: { mu: 0.3 }, er: { mu: 0 } });
  const cost = costOf(['water'], (w, pos) => (pos === 3 ? { err: 1 } : { logRatio: 0.5 }), model);
  assert.equal(cost.latencyCount, 4);
  near(cost.latencySum, (0.5 - 0.1) + (0.5 + 0.2) + 0.5 + 0.5);
  near(cost.latencySquares, 0.4 ** 2 + 0.7 ** 2 + 0.5 ** 2 + 0.5 ** 2);
});

test('a keystroke is predicted from its longest context with enough timed keystrokes, else from all typing', () => {
  const model = judged({ wat: { errorRate: 0.3, latN: 5 }, at: { errorRate: 0.1, mu: 0.2 } }, { globalRate: 0.05 });
  const cost = costOf(['water'], (w, pos) => ({ logRatio: pos === 2 ? 0.2 : 0 }), model);
  near(cost.expectedError, 1 - 0.95 ** 4 * 0.9);
  near(cost.latencySum, 0);
});

// Design choice: a context made up mostly of the word itself would predict
// the word from its own typing and hide its difficulty, so a keystroke is
// predicted from a shorter context while the word's occurrences so far are
// over a quarter of the context's keystrokes.
test('a context made up mostly of the word’s own occurrences gives way to a shorter one', () => {
  const contexts = { aut: { errorRate: 0.4 }, ut: { errorRate: 0.1 } };
  const typed = { aut: 30, ut: 1000 };
  const auto = (ownCount) => costOf(['auto'], () => ({}), judged(contexts, { typed, globalRate: 0 }), ownCount).expectedError;
  near(auto(7), 0.4);
  near(auto(8), 0.1);
});

test('the first letter is predicted from the context with the space before it, never from the letter alone', () => {
  const contexts = { ' w': { errorRate: 0.3 }, w: { errorRate: 0.1 } };
  const cost = costOf(['water'], () => ({}), judged(contexts, { typed: { ' w': 10 }, globalRate: 0 }), 100);
  near(cost.expectedError, 0.3);
});
