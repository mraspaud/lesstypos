'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { typeAsWritten, typist } = require('./helpers/typing');
const { buildEpub } = require('./helpers/zip');

// Functionality: in prose, a new chapter shows its title, typed as a heading
// line that ends with Enter (user decision).
const FT = load();
const PARAGRAPH = FT.session.PARAGRAPH;

// A text of chapters given as [title, words]: its words and chapter starts.
function chaptered(chapters) {
  const words = [], starts = [];
  for (const [title, text] of chapters) {
    starts.push({ title, start: words.length });
    words.push(...text.split(' '));
  }
  return { id: 'c', title: 'Chapters', words, chapters: starts, pos: 0 };
}
const repeated = (n, word) => Array.from({ length: n }, () => word).join(' ');
const THREE = chaptered([['CHAPTER I. Down the Rabbit-Hole', 'Alice was tired.'], ['CHAPTER II. The Pool', 'Curiouser and curiouser!'], ['CHAPTER III. A Race', 'They were wet.']]);
const prose = (text, batch) => FT.trainer.create({ seed: 1 }).newExercise({ type: 'prose', text, batch });
// A prose exercise's items as one line each: # for a title word, ¶ for Enter.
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

test('a title with no words to type gives no heading, and the chapter before still ends with Enter', () => {
  for (const title of ['', '* * *', '—', '…']) {
    const text = chaptered([['Day', 'One day.'], [title, 'Then night.']]);
    assert.deepEqual(shown(prose(text, 4).words).slice(2), ['day.¶', 'Then', 'night.'], JSON.stringify(title));
  }
});

// Functionality: a title's words are the words the book would give for it.
test('a title is split into words as the book is, its punctuation kept and lone dashes dropped', () => {
  assert.deepEqual(plain(FT.books.titleWords('CHAPTER I. Down the Rabbit-Hole')), ['CHAPTER', 'I.', 'Down', 'the', 'Rabbit-Hole']);
  assert.deepEqual(plain(FT.books.titleWords('Book II — The Return…')), ['Book', 'II', 'The', 'Return...']);
  assert.deepEqual(plain(FT.books.titleWords('I—The Æsir')), ['I—The', 'AEsir']);
});

test('a title gives the very words the same line gives in the book', () => {
  for (const line of ['Chapter 3½', 'A Return — at 2¼ o’clock…', 'The [1] _café_ of Œdipus']) {
    assert.deepEqual(plain(FT.books.titleWords(line)), plain(FT.books.fromText(line).chapters[0].words), line);
  }
});

// Functionality: a title the import made up (the text before the first
// heading, a text of one chapter) is no title of the book, and is not typed.
const PREFACED = repeated(200, 'preface') + '\n\nCHAPTER I.\n\n' + repeated(200, 'story');
const storedBook = (raw) => FT.books.toText(FT.books.fromText(raw), 'b');

test('a pasted text with a long preface before its first chapter does not start with a made-up title', () => {
  for (const raw of [PREFACED, 'Title: The Book\n\n*** START OF THE PROJECT GUTENBERG EBOOK THE BOOK ***\n\n' + PREFACED]) {   // the lead named after the book, too
    const text = storedBook(raw);
    assert.equal(text.pos, 0);
    assert.deepEqual(shown(prose(text, 1).words), ['preface']);
    assert.deepEqual(shown(prose({ ...text, pos: 199 }, 2).words), ['preface¶', '#CHAPTER', '#I.¶', 'story']);
  }
});

test('a made-up title is marked when the book is stored', () => {
  assert.deepEqual(plain(storedBook(PREFACED).chapters.map((c) => !!c.synthetic)), [true, false]);
  assert.deepEqual(plain(storedBook(repeated(30, 'plain')).chapters.map((c) => !!c.synthetic)), [true]);
});

test('a book stored before titles were marked does not type its Opening either', () => {
  const text = chaptered([['Opening', 'Before it began.'], ['CHAPTER I.', 'It began.']]);
  assert.deepEqual(shown(prose(text, 4).words), ['Before', 'it', 'began.¶', '#CHAPTER', '#I.¶', 'It']);
});

// Functionality: a chapter whose text already opens with its title (an EPUB
// heading set as a paragraph) types it once, as the text.
test('a title the chapter already opens with is not typed twice', async () => {
  const body = (title, word) => `<p class="chapter-title">${title}</p><p>${repeated(160, word)}</p>`;
  const book = await FT.books.fromEpub(buildEpub({
    chapters: [{ href: 'one.xhtml', body: body('CHAPTER ONE', 'one') }, { href: 'two.xhtml', body: body('Chapter Two.', 'two') }],
    nav: '<li><a href="one.xhtml">CHAPTER ONE</a></li><li><a href="two.xhtml">Chapter two</a></li>',
  }));
  const text = FT.books.toText(book, 'e');
  assert.deepEqual(shown(prose(text, 3).words), ['CHAPTER', 'ONE¶', 'one']);
  assert.deepEqual(shown(prose({ ...text, pos: 161 }, 4).words), ['one¶', 'Chapter', 'Two.¶', 'two']);
  assert.equal(text.words[text.chapters[1].start], 'Chapter');   // the stored words are as they were
});

test('a chapter that opens with only part of its title still has the title typed', () => {
  const text = chaptered([['One', 'One day.'], ['The Pool of Tears', 'The pool was deep.']]);
  assert.deepEqual(shown(prose({ ...text, pos: 2 }, 2).words), ['#The', '#Pool', '#of', '#Tears¶', 'The', 'pool']);
});

// Functionality: title words are not words of the text, so the reading
// place counts and matches only the text's own words.
const LONG = chaptered([['CHAPTER I. Down the Rabbit-Hole', 'one two three four five six seven eight'], ['CHAPTER II. The Pool', 'nine ten eleven twelve thirteen fourteen']]);
// The first n items of a prose exercise typed as written (Enter after a
// title) and finished: the trainer, and the exercise's raw record and summary.
function typedProse(text, n) {
  const tr = FT.trainer.create({ seed: 2 });
  const ex = tr.newExercise({ type: 'prose', text });
  const { words, t } = typeAsWritten(FT, ex.words.slice(0, n));
  return { tr, ...tr.finish({ type: 'prose', startedAt: Date.UTC(2026, 11, 1), durationMs: t, words, text: ex.text }) };
}
const typedRaw = (text, n) => typedProse(text, n).raw;

test('typed title words keep their mark', () => {
  const raw = typedRaw({ ...LONG, pos: 6 }, 4);
  assert.deepEqual(plain(raw.words.map((w) => !!w.meta.title)), [false, false, true, true]);
});

test('an exercise typed across a chapter title saves the same place as the same words without it', () => {
  const untitled = { ...LONG, chapters: undefined, pos: 4 };
  const across = typedRaw({ ...LONG, pos: 4 }, 4 + 4 + 3), plainly = typedRaw(untitled, 4 + 3);
  assert.deepEqual(plain(across.text), plain(plainly.text));
  assert.equal(across.text.to, 11);
  assert.equal(FT.books.placeAfter(LONG, across.text.from, across.words), 11);
});

test('an exercise that stops inside a title saves the chapter start, so the title comes again', () => {
  const raw = typedRaw({ ...LONG, pos: 8 }, 2);
  assert.equal(raw.text.to, 8);
  assert.equal(FT.books.placeAfter(LONG, raw.text.from, raw.words), 8);
});

test('a place saved after a skip is repaired across a chapter title too', () => {
  const raw = typedRaw({ ...LONG, pos: 4 }, 4 + 4 + 3);
  assert.equal(FT.books.placeAfterSkip(LONG, raw.text.from, raw.words), 11);
});

test('the chapter reached is the new one from the first word of its title on', () => {
  const words = FT.session.create(prose({ ...LONG, pos: 6 }, 4).words).state().words;
  const reached = (n) => FT.books.chapterReached(LONG, 6, words.slice(0, n)).title;
  assert.deepEqual([0, 1, 2, 3, 6].map(reached), ['CHAPTER I. Down the Rabbit-Hole', 'CHAPTER I. Down the Rabbit-Hole',
    'CHAPTER II. The Pool', 'CHAPTER II. The Pool', 'CHAPTER II. The Pool']);
});

// Functionality: timed prose ends at a sentence end (user decision), and a
// title ends no sentence, so it never stops inside a title or right after
// one (the title would come again next time).
test('timed prose stops before a chapter title, never inside or right after it', () => {
  const s = FT.session.create(prose({ ...THREE, pos: 1 }, 4).words);
  const hands = typist(s), ends = [];
  for (const typed of ['was ', 'tired.\n', 'CHAPTER ', 'II. ', 'The ', 'Pool\n', 'Curiouser ']) { hands.type(typed); ends.push(s.atSentenceEnd()); }
  assert.deepEqual(ends, [false, true, false, false, false, false, false]);
});

// Functionality: title words are typed text, so they feed the statistics
// like prose, and a past exercise's summary still opens.
test('a title typed in prose counts in its summary, also when the summary is opened again later', () => {
  const { tr, raw, summary } = typedProse({ ...LONG, pos: 4 }, 11);
  assert.equal(summary.metrics.words, 11);
  assert.equal(summary.metrics.firstAttemptAccuracy, 1);   // Enter after the title, as written
  assert.deepEqual(plain(summary.sources), { prose: 11 });
  const stored = FT.codec.decodeSession(JSON.parse(JSON.stringify(FT.codec.encodeSession(raw))));
  assert.ok(stored.words.some((w) => w.meta.title));
  const reopened = tr.summarize(stored);
  assert.deepEqual(plain(reopened.metrics), plain(summary.metrics));
  assert.deepEqual(plain(reopened.timeline), plain(summary.timeline));
});
