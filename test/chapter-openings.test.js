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

test('words without letters neither start nor end the run', () => {
  assert.equal(casedChapter('IN 1898, A psychologist'), 'In 1898, a psychologist');
  assert.equal(casedChapter('1898. — THE YEAR began'), '1898. — The year began');
  assert.equal(casedChapter('IN 1965, a man'), 'In 1965, a man');
});

test('a chapter that opens with its own title keeps the title as written, and the run after it is cased', () => {
  assert.equal(cased(stored([['Chapter II. The Pool', ['CHAPTER II. THE POOL', 'IT WAS the best']]])), 'CHAPTER II. THE POOL It was the best');
  assert.equal(cased(stored([['CHAPTER IV', ['CHAPTER IV IT WAS the best']]])), 'CHAPTER IV It was the best');
});

test('in a text stored without paragraphs, the run ends with its chapter', () => {
  const text = { ...stored([['One', ['THE PERIOD']], ['Two', ['IT WAS the best']]]), breaks: undefined };
  assert.equal(cased(text), 'The period It was the best');
});

test('a chapter without a run of capitals is left as it is', () => {
  assert.equal(casedChapter('It was the best of times, said NASA.'), null);
});
