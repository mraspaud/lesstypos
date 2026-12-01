'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: a training programme guides the user through its enabled
// exercises in order, can skip, repeat or finish early, and an interrupted
// programme can be resumed later the same day.

const FT = load();
const types = (r) => { const out = []; while (r.current()) { out.push(r.current().type); r.complete({}); } return out; };

test('the default programme is the 20-minute daily training', () => {
  const d = plain(FT.programme.DEFAULT);
  assert.deepEqual(d.steps.map((s) => [s.type, s.minutes]), [['warmup', 2], ['relaxed', 5], ['bursts', 3], ['prose', 7], ['targeted', 3]]);
  assert.equal(FT.programme.totalMinutes(FT.programme.DEFAULT), 20);
});

test('the runner visits enabled steps in order', () => {
  const def = JSON.parse(JSON.stringify(FT.programme.DEFAULT));
  def.steps[2].enabled = false;
  assert.deepEqual(types(FT.programme.runner(def, { day: 1 })), ['warmup', 'relaxed', 'prose', 'targeted']);
});

test('skip, repeat and finish early', () => {
  const r = FT.programme.runner(FT.programme.DEFAULT, { day: 1 });
  r.complete({ wpm: 50 });            // warmup
  r.skip();                            // relaxed skipped
  assert.equal(r.current().type, 'bursts');
  r.complete({ wpm: 70 });
  r.repeat();                          // bursts again
  assert.equal(r.current().type, 'bursts');
  r.complete({ wpm: 72 });
  r.finishEarly();
  assert.equal(r.current(), null);
  assert.equal(r.done(), true);
  assert.deepEqual(plain(r.results().map((x) => [x.type, !!x.skipped])),
    [['warmup', false], ['relaxed', true], ['bursts', false], ['bursts', false]]);
});

test('an interrupted programme resumes the same day but not the next', () => {
  const r = FT.programme.runner(FT.programme.DEFAULT, { day: 10 });
  r.complete({});
  const saved = JSON.parse(JSON.stringify(r.toJSON()));
  const same = FT.programme.resume(saved, 10);
  assert.equal(same.current().type, 'relaxed');
  assert.equal(same.results().length, 1);
  assert.equal(FT.programme.resume(saved, 11), null);
  const finished = FT.programme.runner(FT.programme.DEFAULT, { day: 10 });
  finished.finishEarly();
  assert.equal(FT.programme.resume(JSON.parse(JSON.stringify(finished.toJSON())), 10), null);
});

test('step durations come from the definition', () => {
  const def = JSON.parse(JSON.stringify(FT.programme.DEFAULT));
  def.steps[0].minutes = 0.1;
  assert.equal(FT.programme.runner(def, { day: 1 }).current().minutes, 0.1);
});

test('a run has an id that survives resuming', () => {
  const r = FT.programme.runner(FT.programme.DEFAULT, { day: 3 });
  assert.ok(r.id());
  r.complete({});
  assert.equal(FT.programme.resume(JSON.parse(JSON.stringify(r.toJSON())), 3).id(), r.id());
  assert.notEqual(FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).id(), r.id());
});

// Day numbers (FT.days.number) of local weekdays: day 0, 1 January 1970, was a Thursday.
const MONDAY = 4, TUESDAY = 5, THURSDAY = 7;
const withBurstsOn = (days) => {
  const def = JSON.parse(JSON.stringify(FT.programme.DEFAULT));
  def.steps[2].days = days;
  return def;
};

test('a day number has its local weekday, 0 for Sunday as in Date.getDay', () => {
  assert.deepEqual([0, 3, MONDAY, TUESDAY, THURSDAY].map(FT.days.weekday), [4, 0, 1, 2, 4]);
  assert.equal(FT.days.weekday(FT.days.number(new Date(2026, 11, 1, 23, 30).getTime())), new Date(2026, 11, 1).getDay());
});

test('a step scheduled on some weekdays runs on those days only; a step without days runs every day', () => {
  const def = withBurstsOn([1, 4]);
  assert.deepEqual(types(FT.programme.runner(def, { day: MONDAY })), ['warmup', 'relaxed', 'bursts', 'prose', 'targeted']);
  assert.deepEqual(types(FT.programme.runner(def, { day: TUESDAY })), ['warmup', 'relaxed', 'prose', 'targeted']);
  assert.deepEqual(types(FT.programme.runner(def, { day: THURSDAY })), ['warmup', 'relaxed', 'bursts', 'prose', 'targeted']);
});

test('what is left of a run, resumed or skipped through, counts today’s steps only', () => {
  const r = FT.programme.runner(withBurstsOn([1, 4]), { day: TUESDAY });
  r.complete({});
  assert.deepEqual(plain(r.upcoming().map((s) => s.type)), ['relaxed', 'prose', 'targeted']);
  r.complete({});
  const resumed = FT.programme.resume(JSON.parse(JSON.stringify(r.toJSON())), TUESDAY);
  assert.equal(resumed.current().type, 'prose');
  resumed.skip();
  assert.equal(resumed.current().type, 'targeted');
});

test('the minutes of a day count the steps scheduled that day; without a day, every enabled step', () => {
  const def = withBurstsOn([1, 4]);
  assert.equal(FT.programme.totalMinutes(def, MONDAY), 20);
  assert.equal(FT.programme.totalMinutes(def, TUESDAY), 17);
  assert.equal(FT.programme.totalMinutes(def), 20);
  assert.deepEqual(plain(FT.programme.stepsOn(def, TUESDAY).map((s) => s.type)), ['warmup', 'relaxed', 'prose', 'targeted']);
});

test('the next day with a step to run: tomorrow or later in the week, none without steps', () => {
  const allOn = (days) => { const d = JSON.parse(JSON.stringify(FT.programme.DEFAULT)); d.steps.forEach((s) => { s.days = days; }); return d; };
  assert.equal(FT.programme.nextDay(allOn([4]), TUESDAY), THURSDAY);
  assert.equal(FT.programme.nextDay(allOn([2]), TUESDAY), TUESDAY + 7);
  assert.equal(FT.programme.nextDay(FT.programme.DEFAULT, TUESDAY), TUESDAY + 1);
  const off = JSON.parse(JSON.stringify(FT.programme.DEFAULT)); off.steps.forEach((s) => { s.enabled = false; });
  assert.equal(FT.programme.nextDay(off, TUESDAY), null);
});
