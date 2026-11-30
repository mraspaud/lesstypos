'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: measuring whether training helps (FT.effect). A random half
// of the newly confirmed items waits before it is trained (a waiting-list
// control), and the change of trained items is compared with the change of
// waiting ones over the same days, in words the trainer did not choose.
const FT = load();

const letters = 'abcdefghijklmnopqrstuvwxyz ';
const sequenceKeys = () => Array.from(letters).flatMap((a) => Array.from(letters).map((b) => FT.effect.itemKey.sequence(a + b)));

test('the waiting list takes about half of the items, drawn at random', () => {
  const keys = sequenceKeys(), waiting = keys.filter(FT.effect.waits).length;
  assert.ok(Math.abs(waiting / keys.length - 0.5) < 0.05, waiting + ' of ' + keys.length);
});

test('whether an item waits depends on its key only, so a rebuild draws the same', () => {
  const keys = sequenceKeys(), again = load();
  assert.deepEqual(keys.map((k) => again.effect.waits(k)), keys.map((k) => FT.effect.waits(k)));
});

test('a sequence and a slip pair have keys of their own', () => {
  assert.notEqual(FT.effect.itemKey.sequence('tn'), FT.effect.itemKey.pair('t', 'n'));
  assert.notEqual(FT.effect.itemKey.pair('t', 'n'), FT.effect.itemKey.pair('n', 't'));
});

// ---------- what an exercise shows of each item ----------
// Words as an exercise typed them: [target, source] each, typed by script.
const { typedWords } = require('./helpers/typing');
function exercise(words, script) {
  const typed = typedWords(FT, words.map(([word, source]) => ({ word, source })), script);
  const analyses = FT.align.analyzeWords(typed, {});
  return FT.effect.observe({ words: typed, analyses, records: FT.timing.extract(typed, analyses).records, options: {} });
}

test('an exercise is measured on the words the trainer did not choose: prose, the random sample and frontier words', () => {
  const seen = exercise([['cat', 'random'], ['cat', 'target'], ['cat', 'prose'], ['cat', 'maintenance'], ['cat', 'frontier']],
    'cs<at ' + 'cs<at ' + 'cs<at ' + 'cs<at ' + 'cat ');
  assert.equal(seen.sequences.ca[0], 3);          // keystrokes of a after c
  assert.equal(seen.sequences.ca[1], 2);          // their errors
  assert.equal(seen.presses.a, 3);
  assert.equal(seen.slips[FT.effect.itemKey.pair('a', 's')], 2);
});

test('a sequence that reaches back into a chosen word is not measured, its shorter part is', () => {
  const seen = exercise([['tin', 'target'], ['at', 'random']], 'tin at ');
  assert.equal(seen.sequences[' a'], undefined);  // the space ends the chosen word
  assert.equal(seen.sequences.at[0], 1);
  assert.equal(seen.sequences.a[0], 1);
});

test('the time of a measured keystroke is its clean interval against the exercise’s typical one, on the log scale', () => {
  const seen = exercise([['tat', 'random'], ['tat', 'random'], ['tat', 'random']], 'tat tat tat ');
  const [, , timed, logSum] = seen.sequences.at;
  assert.equal(timed, 3);
  assert.ok(Math.abs(logSum) < 1e-9);             // every interval alike: the typical one
});
