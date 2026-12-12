'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { buildEpub } = require('./helpers/zip');

// Functionality: a chapter whose first words are printed in capitals or small
// caps ("IT WAS THE best of times") is typed in sentence case (user decision,
// 12 Dec); capitals elsewhere stay as written.
const FT = load();

// A stored text of chapters given as [title, paragraphs]: its words, the
// indices of the words that end its paragraphs, and its chapter starts.
function stored(chapters) {
  const words = [], breaks = [], starts = [];
  for (const [title, paragraphs] of chapters) {
    starts.push({ title, start: words.length });
    for (const paragraph of paragraphs) {
      words.push(...paragraph.split(' '));
      breaks.push(words.length - 1);
    }
  }
  breaks.pop();
  return { id: 'c', title: 'Book', words, breaks, chapters: starts, pos: 0 };
}
const cased = (text) => { const words = FT.books.casedOpenings(text); return words && plain(words).join(' '); };
const casedChapter = (...paragraphs) => cased(stored([['One', paragraphs]]));

test('a run of capitals opening a chapter is typed in sentence case', () => {
  assert.equal(casedChapter('IT WAS THE best of times'), 'It was the best of times');
  assert.equal(casedChapter('CHRISTMAS won’t be Christmas'), 'Christmas won’t be Christmas');
  assert.equal(casedChapter('IN THE 1940S, a Dutch scientist'), 'In the 1940s, a Dutch scientist');
});

test('capitals after the opening run stay as written', () => {
  assert.equal(casedChapter('IT WAS late, said the BBC.', 'Then NASA shouted STOP! to Henry VIII.'),
    'It was late, said the BBC. Then NASA shouted STOP! to Henry VIII.');
});

test('the pronoun I and its forms keep their capital in the run', () => {
  assert.equal(casedChapter('WHEN I WAS BORN, I’M TOLD, I’LL I’D I’VE I\'M it rained'), 'When I was born, I’m told, I’ll I’d I’ve I\'m it rained');
  assert.equal(casedChapter('I\'M HOME now'), 'I\'m home now');
  assert.equal(casedChapter('I WAS born'), 'I was born');
  assert.equal(casedChapter('IF IT IS INDIA, IRIS said'), 'If it is india, iris said');
});

test('punctuation in the run is kept', () => {
  assert.equal(casedChapter('“CHRISTMAS, WON’T—IT? be'), '“Christmas, won’t—it? be');
});

test('a run of a single one-letter word is unchanged', () => {
  assert.equal(casedChapter('A storm came'), null);
  assert.equal(casedChapter('“I said'), null);
});

test('the run ends at a word with lowercase letters', () => {
  assert.equal(casedChapter('THE McDONALD FARM was'), 'The McDONALD FARM was');
});

test('the run ends with its paragraph, and every chapter’s opening is cased', () => {
  const text = stored([['One', ['THE PERIOD', 'IT WAS the best']], ['Two', ['CHRISTMAS WON’T be Christmas']]]);
  assert.equal(cased(text), 'The period IT WAS the best Christmas won’t be Christmas');
});

test('a sentence that ends inside the run lets the next begin with a capital, but not after a title like Mr.', () => {
  assert.equal(casedChapter('STOP. WHO GOES THERE? said he'), 'Stop. Who goes there? said he');
  assert.equal(casedChapter('“HALT!” CRIED THE guard'), '“Halt!” Cried the guard');
  assert.equal(casedChapter('MR. AND MRS. DURSLEY, DR. WHO AND ST. JOHN were'), 'Mr. and mrs. dursley, dr. who and st. john were');
});

test('a letter after a digit in its word is not capitalised', () => {
  assert.equal(casedChapter('4TH OF JULY was hot'), '4th of july was hot');
  assert.equal(casedChapter('1940S WERE good'), '1940s were good');
  assert.equal(casedChapter('“’TWAS THE night'), '“’Twas the night');
});

test('words without letters neither start nor end the run', () => {
  assert.equal(casedChapter('IN 1898, A psychologist'), 'In 1898, a psychologist');
  assert.equal(casedChapter('1898. — THE YEAR began'), '1898. — The year began');
  assert.equal(casedChapter('IN 1965, a man'), 'In 1965, a man');
});

test('a chapter that opens with its own title keeps the title as written, and the run after it is cased', () => {
  assert.equal(cased(stored([['Chapter II. The Pool', ['CHAPTER II. THE POOL', 'IT WAS the best']]])), 'CHAPTER II. THE POOL It was the best');
  assert.equal(cased(stored([['CHAPTER IV', ['CHAPTER IV IT WAS the best']]])), 'CHAPTER IV It was the best');
});

test('words of a script without capitals are not a run of capitals', () => {
  assert.equal(casedChapter('שלום HELLO world'), null);
  assert.equal(casedChapter('IT WAS שלום AND then'), 'It was שלום AND then');
});

test('known limitation: a title that is also the opening’s first words is taken for the title', () => {
  assert.equal(cased(stored([['One', ['ONE DAY I WENT out']]])), 'ONE Day I went out');
});

test('label paragraphs before the opening, a chapter number or no letters at all, stay as written', () => {
  assert.equal(casedChapter('1', 'IT WAS THE best'), '1 It was the best');
  assert.equal(casedChapter('* * *', 'CHAPTER IV.', 'IT WAS THE best'), '* * * CHAPTER IV. It was the best');
});

test('in a text stored without paragraphs, the run ends with its chapter', () => {
  const text = { ...stored([['One', ['THE PERIOD']], ['Two', ['IT WAS the best']]]), breaks: undefined };
  assert.equal(cased(text), 'The period It was the best');
});

test('a word the book prints in capitals elsewhere keeps them in the run; the openings themselves do not count', () => {
  const text = stored([['One', ['NASA’S CHIEF SPOKE today.', 'Later NASA said more.']], ['Two', ['IT WAS THE end.']], ['Three', ['THE END came.']]]);
  assert.equal(cased(text), 'NASA’s chief spoke today. Later NASA said more. It was the end. The end came.');
});

test('capitals count as the book’s own only amid words that are not: front matter and shouting do not', () => {
  const text = stored([['Copyright', ['All rights reserved.', 'PRINTED IN THE UNITED STATES OF AMERICA']],
    ['One', ['He cried STOP IN THE NAME OF THE law, and OF course NASA came.']], ['Two', ['IN THE 1940S, NASA said']]]);
  assert.equal(cased(text).split(' ').slice(-5).join(' '), 'In the 1940s, NASA said');
});

test('a chapter the import made up is no chapter of the book, and is left as it is', () => {
  const text = stored([['Pasted', ['IT WAS THE best of times']], ['Two', ['IT WAS late']]]);
  text.chapters[0].synthetic = true;
  assert.equal(cased(text), 'IT WAS THE best of times It was late');
  assert.equal(cased(stored([['Opening', ['IT WAS THE best']], ['Two', ['and then']]])), null);   // stored before made-up titles were marked
  assert.deepEqual(plain(FT.books.fromText('IT WAS THE best of times.').chapters[0].words.slice(0, 3)), ['IT', 'WAS', 'THE']);
});

test('a chapter without paragraph breaks ends its run with the chapter, though later chapters have breaks', () => {
  const text = stored([['One', ['THE PERIOD']], ['Two', ['IT WAS the best', 'and more']]]);
  text.breaks = text.breaks.filter((b) => b >= 2);   // chapter one's paragraph end was not kept
  assert.equal(cased(text), 'The period It was the best and more');
});

test('a chapter without a run of capitals is left as it is', () => {
  assert.equal(casedChapter('It was the best of times, said NASA.'), null);
});

// Functionality: books are imported with their chapter openings cased.
const chapterTexts = (book) => plain(book.chapters.map((c) => [c.title, c.words.join(' ')]));

test('a plain-text book is imported with its chapter openings in sentence case and its titles as written', () => {
  const book = FT.books.fromText('CHAPTER I\n\nIT WAS THE best of times, said NASA.\n\nTHE END came.\n\nCHAPTER II\n\nCHRISTMAS WON’T be Christmas.');
  assert.deepEqual(chapterTexts(book), [
    ['CHAPTER I', 'It was the best of times, said NASA. THE END came.'],
    ['CHAPTER II', 'Christmas won’t be Christmas.'],
  ]);
});

test('an imported book keeps in the opening run the capitals it prints elsewhere, but not those of its openings or paragraph flourishes', () => {
  const book = FT.books.fromText('CHAPTER I\n\nNASA ANNOUNCED a launch.\n\nIT was late, and NASA said more.\n\n' +
    'CHAPTER II\n\nIT WAS THE end.\n\nCHAPTER III\n\nTHE END came.');
  assert.deepEqual(chapterTexts(book).map(([, words]) => words), [
    'NASA announced a launch. It was late, and NASA said more.', 'It was the end.', 'The end came.']);
});

test('an EPUB chapter whose number is a paragraph of its own, unlike its title, is cased after it', async () => {
  const book = await FT.books.fromEpub(buildEpub({
    chapters: [{ href: 'four.xhtml', body: '<p class="cn">CHAPTER IV.</p><p>IT WAS THE best of times.</p>' }],
    nav: '<li><a href="four.xhtml">Chapter 4: Times</a></li>',
  }));
  assert.deepEqual(chapterTexts(book), [['Chapter 4: Times', 'CHAPTER IV. It was the best of times.']]);
});

test('an EPUB is imported with its chapter openings in sentence case, after a title its text opens with', async () => {
  const book = await FT.books.fromEpub(buildEpub({
    chapters: [{ href: 'one.xhtml', body: '<h2>CHAPTER I</h2><p>IT WAS THE best of times, said NASA.</p><p>THE END came.</p>' },
      { href: 'two.xhtml', body: '<p class="chapter">CHAPTER II</p><p>CHRISTMAS WON’T be Christmas.</p>' }],
    nav: '<li><a href="one.xhtml">CHAPTER I</a></li><li><a href="two.xhtml">CHAPTER II</a></li>',
  }));
  assert.deepEqual(chapterTexts(book), [
    ['CHAPTER I', 'It was the best of times, said NASA. THE END came.'],
    ['CHAPTER II', 'CHAPTER II Christmas won’t be Christmas.'],
  ]);
});

// Functionality: words typed in capitals before an opening was cased still
// follow the book; any other difference of case is a different word.
const typedAs = (line) => line.split(' ').map((target) => ({ target }));

test('words typed before the opening was cased still follow the book, for the place reached', () => {
  const text = stored([['One', ['It was the best of times, it was the worst of times']]]);
  assert.equal(FT.books.placeAfter(text, 0, typedAs('IT WAS THE best of')), 5);
  assert.equal(FT.books.placeAfterSkip(text, 0, typedAs('IT WAS THE best of')), 5);
});

test('after a skip, prose resumes at an opening typed in capitals before it was cased', () => {
  const text = stored([['One', ['a b c d e f']], ['Two', ['It was the best of times']]]);
  assert.equal(FT.books.placeAfterSkip(text, 0, typedAs('a b IT WAS THE best')), 10);
});

test('a word typed in another case than capitals is another word', () => {
  const text = { words: 'a b c it was the d e It was the f g h'.split(' '), chapters: [{ title: 'x', start: 0 }], pos: 5 };
  assert.equal(FT.books.placeAfter(text, 3, typedAs('It was')), null);
  assert.equal(FT.books.placeAfterSkip(text, 0, typedAs('a b It was the')), 11);
});
