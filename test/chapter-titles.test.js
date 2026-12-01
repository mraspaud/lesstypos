'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: in prose, a new chapter shows its title, typed as a heading
// line that ends with Enter (user decision).
const FT = load();
const PARAGRAPH = FT.session.PARAGRAPH;

// A text of chapters given as [title, words]: its words and chapter starts.
function chaptered(chapters, extra = {}) {
  const words = [], starts = [];
  for (const [title, text] of chapters) {
    starts.push({ title, start: words.length });
    words.push(...text.split(' '));
  }
  return { id: 'c', title: 'Chapters', words, chapters: starts, pos: 0, ...extra };
}
const THREE = chaptered([['CHAPTER I. Down the Rabbit-Hole', 'Alice was tired.'], ['CHAPTER II. The Pool', 'Curiouser and curiouser!'], ['CHAPTER III. A Race', 'They were wet.']]);
const prose = (text, batch) => FT.trainer.create({ seed: 1 }).newExercise({ type: 'prose', text, batch });
const shown = (items) => plain(items.map((w) => (w.title ? '#' : '') + w.word + (w.sep === PARAGRAPH ? '¶' : '')));

test('a take that crosses a chapter start types the chapter title first, ending with Enter', () => {
  const ex = prose({ ...THREE, pos: 1 }, 4);
  assert.deepEqual(shown(ex.words), ['was', 'tired.¶', '#CHAPTER', '#II.', '#The', '#Pool¶', 'Curiouser', 'and']);
});

test('title words are prose words marked as a title', () => {
  const title = prose({ ...THREE, pos: 1 }, 4).words.filter((w) => w.title);
  assert.ok(title.length && title.every((w) => w.source === 'prose' && w.title === true));
});

test('a take that starts at a chapter start begins with its title', () => {
  const ex = prose({ ...THREE, pos: 3 }, 2);
  assert.deepEqual(shown(ex.words), ['#CHAPTER', '#II.', '#The', '#Pool¶', 'Curiouser', 'and']);
});

test('one take can cross several chapters, and more() goes on with the next title', () => {
  const ex = prose(THREE, 7);
  assert.deepEqual(shown(ex.words), ['#CHAPTER', '#I.', '#Down', '#the', '#Rabbit-Hole¶', 'Alice', 'was', 'tired.¶',
    '#CHAPTER', '#II.', '#The', '#Pool¶', 'Curiouser', 'and', 'curiouser!¶', '#CHAPTER', '#III.', '#A', '#Race¶', 'They']);
  assert.deepEqual(shown(ex.more(5)), ['were', 'wet.']);
});

test('a text without chapters, or of a single one, is typed as before', () => {
  const words = 'One two. Three four.'.split(' ');
  for (const text of [{ id: 'p', words, breaks: [1], pos: 0 }, { id: 'p', words, breaks: [1], chapters: [{ title: 'Text', start: 0 }], pos: 0 }]) {
    assert.deepEqual(shown(prose(text).words), ['One', 'two.¶', 'Three', 'four.']);
  }
});

test('a title is split into words as the book is, its punctuation kept and lone dashes dropped', () => {
  assert.deepEqual(plain(FT.books.titleWords('CHAPTER I. Down the Rabbit-Hole')), ['CHAPTER', 'I.', 'Down', 'the', 'Rabbit-Hole']);
  assert.deepEqual(plain(FT.books.titleWords('Book II — The Return…')), ['Book', 'II', 'The', 'Return...']);
  assert.deepEqual(plain(FT.books.titleWords('I—The Æsir')), ['I—The', 'AEsir']);
});
