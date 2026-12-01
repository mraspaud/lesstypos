'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');
const { typeCorrectly, typist } = require('./helpers/typing');

// Functionality: reading a book between daily trainings, and prose that ends
// at a sentence end when its time is up.
const FT = load();

test('home offers the daily training until it is done today, then reading; a started training is resumed first', () => {
  const choose = FT.programme.homeDefault;
  assert.equal(choose({ trainedToday: false, resumable: false }), 'train');
  assert.equal(choose({ trainedToday: true, resumable: false }), 'read');
  assert.equal(choose({ trainedToday: true, resumable: true }), 'resume');
});

test('a day counts as trained when an exercise of a daily training was done that day', () => {
  const day = FT.days.number(new Date(2026, 10, 26, 12).getTime());
  const at = (h) => new Date(2026, 10, 26, h).getTime();
  assert.equal(FT.history.trainedOn([{ startedAt: at(9), run: 'r1' }], day), true);
  assert.equal(FT.history.trainedOn([{ startedAt: at(9) }], day), false);                       // practice outside a training
  assert.equal(FT.history.trainedOn([{ startedAt: at(9) - 86400e3, run: 'r0' }], day), false);  // yesterday's training
});

test('a history entry records the daily training it belonged to', () => {
  const tr = FT.trainer.create({ seed: 3 });
  const { words, t } = typeCorrectly(FT, tr.newExercise({ type: 'relaxed' }).words.slice(0, 20));
  tr.finish({ type: 'relaxed', startedAt: new Date(2026, 10, 26, 9).getTime(), durationMs: t, run: 'r7', words });
  assert.equal(tr.history().at(-1).run, 'r7');
});

test('a sentence ends at . ! ? or … , also inside closing quotes, but not after a common abbreviation', () => {
  const ends = FT.text.endsSentence;
  for (const w of ['tired.', 'conversations?”', 'Hi!', 'so…', '(end.)', 'said.’']) assert.ok(ends(w), w);
  for (const w of ['Mr.', 'Mrs.', 'Dr.', 'St.', 'word', 'well,', 'e.g.']) assert.ok(!ends(w), w);
});

test('timed prose may end at the start of a word after a sentence or a paragraph ends, not inside a sentence or a word', () => {
  const s = FT.session.create(['One', 'two.', 'Three', { word: 'four', sep: '\n' }, 'Five']);
  const hands = typist(s), ends = [];
  for (const typed of ['One ', 'two. ', 'Three ', 'four\n', 'F']) { ends.push(s.atSentenceEnd()); hands.type(typed); }
  ends.push(s.atSentenceEnd());
  assert.deepEqual(ends, [false, false, true, false, true, false]);
});
