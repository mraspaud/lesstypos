'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');
const { typist } = require('./helpers/typing');

// Functionality: when a speed-burst round's time is up in the middle of a
// word, that word is finished first, for at most 3 s; with no letter of the
// current word typed, the round ends at once. A word still unfinished when a
// round ends is closed as typed, so the next round starts on a fresh word,
// and it does not count in the round.

const FT = load();
const { waitsForWord, FINISH_WORD_MS } = FT.bursts;
// A session of abcd efgh ijkl with 'abcd efgh ij' typed (a key every 100 ms
// from 100), then the begun word skipped; returns its committed words.
function wordsWithOneSkipped() {
  const s = FT.session.create(['abcd', 'efgh', 'ijkl']);
  typist(s, { at: 100 }).type('abcd efgh ij');
  s.skip();
  return s.state().words.filter((w) => w.committed);
}

test('time up in a begun word waits for the word to be finished', () => {
  assert.equal(waitsForWord(true, 0), true);
  assert.equal(waitsForWord(true, FINISH_WORD_MS - 1), true);
});

test('time up between words ends at once', () => {
  assert.equal(waitsForWord(false, 0), false);
});

test('a begun word is waited for at most 3 s', () => {
  assert.equal(FINISH_WORD_MS, 3000);
  assert.equal(waitsForWord(true, FINISH_WORD_MS), false);
});

test('a word is begun once a letter of it is typed, and no longer once its letters are erased', () => {
  const s = FT.session.create(['cat', 'dog']);
  assert.equal(s.wordStarted(), false);
  const hands = typist(s).type('c');
  assert.equal(s.wordStarted(), true);
  hands.type('at ');
  assert.equal(s.wordStarted(), false);
  hands.type('d<');
  assert.equal(s.wordStarted(), false);
});

test('skipping closes the begun word as typed, at its last key, with a separator the app adds', () => {
  const s = FT.session.create(['cat', 'dog']);
  typist(s, { at: 1000 }).type('ca');
  s.skip();
  const [cat] = s.state().words;
  assert.equal(s.state().wordIndex, 1);
  assert.equal(cat.committed, true);
  assert.equal(cat.typed, 'ca ');
  assert.equal(cat.tEnd, 1100);
  assert.equal(cat.stream.at(-1).auto, true);
  assert.equal(FT.session.closedByApp(cat), true);
});

test('skipping does nothing before a letter of the word is typed', () => {
  const s = FT.session.create(['cat', 'dog']);
  typist(s).type('cat ');
  s.skip();
  assert.equal(s.state().wordIndex, 1);
  assert.equal(s.state().words[1].committed, false);
  assert.equal(FT.session.closedByApp(s.state().words[0]), false);
});

test('a skipped word does not count in its burst round', () => {
  const words = wordsWithOneSkipped();
  assert.equal(FT.bursts.finishedWithin(words[2], 0, 5000), false);
  assert.equal(FT.bursts.roundStats(words, FT.align.analyzeWords(words), 0, 5000).words, 2);
});

test('a skipped word does not count in its round once the exercise is recorded', () => {
  const tr = FT.trainer.create({ seed: 12 });
  const { summary } = tr.finish({ type: 'bursts', startedAt: Date.UTC(2026, 0, 1), durationMs: 5000,
    words: wordsWithOneSkipped(), rounds: [{ start: 0, end: 5000 }] });
  assert.equal(summary.rounds[0].words, 2);
});

test('the word whose space ends a round counts in it once recorded, whatever the digits of its time', () => {
  for (const at of [100.5, 100.567, 100.565, 100.3]) {
    const s = FT.session.create(['abcd', 'efgh', 'ijkl']);
    const end = typist(s, { at }).type('abcd efgh ').t;
    const words = s.state().words.filter((w) => w.committed);
    const live = FT.bursts.roundStats(words, FT.align.analyzeWords(words), at, end).words;
    const { summary } = FT.trainer.create({ seed: 12 }).finish({ type: 'bursts', startedAt: Date.UTC(2026, 0, 1), durationMs: 5000,
      words, rounds: [{ start: at, end }] });
    assert.equal(summary.rounds[0].words, live, 'typing from ' + at);
  }
});
