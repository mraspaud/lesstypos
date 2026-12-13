'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');
const { typist } = require('./helpers/typing');

// Functionality: when the time of a word exercise or a speed-burst round is up
// in the middle of a word, that word is finished first, for at most 3 s; with
// no letter of the current word typed, it ends at once.

const FT = load();
const { waitsForWord, FINISH_WORD_MS } = FT.exercises;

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
