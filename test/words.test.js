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
