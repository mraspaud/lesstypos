'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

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

test('a chapter without a run of capitals is left as it is', () => {
  assert.equal(casedChapter('It was the best of times, said NASA.'), null);
});
