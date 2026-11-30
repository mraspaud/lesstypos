'use strict';
// Reviews fall due on the typist's local calendar day (FT.days), so the
// clock is set where the local and the UTC day differ.
process.env.TZ = 'America/Los_Angeles';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { typeCorrectly } = require('./helpers/typing');
const FT = load();

const lateOn5th = new Date(2026, 0, 5, 23, 30).getTime(), earlyOn6th = new Date(2026, 0, 6, 0, 30).getTime();
const WITH_TH = ['the', 'then', 'this', 'other', 'with', 'that'], WITHOUT_TH = ['and', 'was', 'for', 'you', 'are', 'not'];

// 120 of these words typed correctly in an exercise started at startedAt,
// of the daily-training run `run` when there is one.
function typeWords(tr, startedAt, words, run) {
  const { words: typed, t } = typeCorrectly(FT, Array.from({ length: 120 }, (_, i) => words[i % words.length]));
  tr.finish({ type: 'relaxed', startedAt, durationMs: t, words: typed, run });
}
const typeTh = (tr, startedAt, run) => typeWords(tr, startedAt, WITH_TH, run);
// A trainer that has seen th, now consolidating and due on 6 January; its
// clock reads clock.now.
function consolidatingTh(clock) {
  const tr = FT.trainer.create({ seed: 3, now: () => clock.now });
  typeTh(tr, new Date(2026, 0, 4, 12).getTime());
  tr.model.state().contexts.th.stage = { name: 'consolidating', interval: 1, due: FT.days.number(earlyOn6th) };
  return tr;
}
const thStage = (tr) => plain(tr.model.state().contexts.th.stage);

test('a review is due from local midnight, not before, though UTC is past midnight sooner', () => {
  assert.equal(new Date(lateOn5th).getUTCDate(), 6);
  const clock = { now: lateOn5th }, tr = consolidatingTh(clock);
  const thDue = () => tr.targets().some((t) => t.key === 'th' && t.due);
  assert.equal(thDue(), false);
  clock.now = earlyOn6th;
  assert.equal(thDue(), true);
});

test('an exercise late on the day before its due day checks nothing; one just after midnight checks it', () => {
  const clock = { now: lateOn5th }, tr = consolidatingTh(clock), due = thStage(tr);
  typeTh(tr, lateOn5th);
  assert.deepEqual(thStage(tr), due);
  clock.now = earlyOn6th;
  typeTh(tr, earlyOn6th);
  assert.deepEqual([thStage(tr).interval, thStage(tr).due], [2, FT.days.number(earlyOn6th) + 2]);
});

// Functionality: a session is one run on one day, so a check on its due day
// sees only that day's typing, even when a daily-training run crosses midnight.
test('a run that crosses midnight checks nothing on the new day without that day’s typing of the sequence', () => {
  const clock = { now: lateOn5th }, tr = consolidatingTh(clock);
  tr.model.state().contexts.th.stage = { name: 'improving' };
  typeTh(tr, lateOn5th, 'run-A');
  const due = thStage(tr);
  assert.deepEqual([due.name, due.due], ['consolidating', FT.days.number(earlyOn6th)]);
  clock.now = earlyOn6th;
  typeWords(tr, earlyOn6th, WITHOUT_TH, 'run-A');
  assert.deepEqual(thStage(tr), due);
});

test('the exercises of one run on one day are one session, and the run’s next day a new one', () => {
  const tr = FT.trainer.create({ seed: 3, now: () => lateOn5th });
  typeTh(tr, lateOn5th - 3600e3, 'run-A');
  typeTh(tr, lateOn5th, 'run-A');
  assert.equal(tr.profile().sessionCount, 1);
  typeTh(tr, earlyOn6th, 'run-A');
  assert.equal(tr.profile().sessionCount, 2);
});
