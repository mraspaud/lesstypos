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

// Functionality: title words are not words of the text, so the reading
// place counts and matches only the text's own words.
const { typeCorrectly } = require('./helpers/typing');
const LONG = chaptered([['CHAPTER I. Down the Rabbit-Hole', 'one two three four five six seven eight'], ['CHAPTER II. The Pool', 'nine ten eleven twelve thirteen fourteen']]);
function typedProse(text, n) {
  const tr = FT.trainer.create({ seed: 2 });
  const ex = tr.newExercise({ type: 'prose', text });
  const { words, t } = typeCorrectly(FT, ex.words.slice(0, n));
  return tr.finish({ type: 'prose', startedAt: Date.UTC(2026, 11, 1), durationMs: t, words, text: ex.text }).raw;
}

test('typed title words keep their mark', () => {
  const raw = typedProse({ ...LONG, pos: 6 }, 4);
  assert.deepEqual(plain(raw.words.map((w) => !!w.meta.title)), [false, false, true, true]);
});

test('an exercise typed across a chapter title saves the same place as the same words without it', () => {
  const untitled = { ...LONG, chapters: undefined, pos: 4 };
  const across = typedProse({ ...LONG, pos: 4 }, 4 + 4 + 3), plainly = typedProse(untitled, 4 + 3);
  assert.deepEqual(plain(across.text), plain(plainly.text));
  assert.equal(across.text.to, 11);
  assert.equal(FT.books.placeAfter(LONG, across.text.from, across.words), 11);
});

test('an exercise that stops inside a title saves the chapter start, so the title comes again', () => {
  const raw = typedProse({ ...LONG, pos: 8 }, 2);
  assert.equal(raw.text.to, 8);
  assert.equal(FT.books.placeAfter(LONG, raw.text.from, raw.words), 8);
});

test('a place saved after a skip is repaired across a chapter title too', () => {
  const raw = typedProse({ ...LONG, pos: 4 }, 4 + 4 + 3);
  assert.equal(FT.books.placeAfterSkip(LONG, raw.text.from, raw.words), 11);
});

// Functionality: timed prose ends at a sentence end (user decision), and a
// title ends no sentence, so it never stops inside a title or right after
// one (the title would come again next time).
const { typist } = require('./helpers/typing');

test('timed prose stops before a chapter title, never inside or right after it', () => {
  const s = FT.session.create(prose({ ...THREE, pos: 1 }, 4).words);
  const hands = typist(s), ends = [];
  for (const typed of ['was ', 'tired.\n', 'CHAPTER ', 'II. ', 'The ', 'Pool\n', 'Curiouser ']) { hands.type(typed); ends.push(s.atSentenceEnd()); }
  assert.deepEqual(ends, [false, true, false, false, false, false, false]);
});

// Functionality: title words are typed text, so they feed the statistics
// like prose, and a past exercise's summary still opens.
test('a title typed in prose counts in its summary, also when the summary is opened again later', () => {
  const tr = FT.trainer.create({ seed: 3 });
  const ex = tr.newExercise({ type: 'prose', text: { ...LONG, pos: 4 } });
  const { words, t } = typeCorrectly(FT, ex.words.slice(0, 11));
  const { raw, summary } = tr.finish({ type: 'prose', startedAt: Date.UTC(2026, 11, 1), durationMs: t, words, text: ex.text });
  assert.equal(summary.metrics.words, 11);
  assert.deepEqual(plain(summary.sources), { prose: 11 });
  const stored = FT.codec.decodeSession(JSON.parse(JSON.stringify(FT.codec.encodeSession(raw))));
  assert.ok(stored.words.some((w) => w.meta.title));
  const reopened = tr.summarize(stored);
  assert.deepEqual(plain(reopened.metrics), plain(summary.metrics));
  assert.deepEqual(plain(reopened.timeline), plain(summary.timeline));
});
