'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: settings coming from storage or a pasted backup are cleaned
// to known keys, types and values, so they can never inject markup or break
// a screen.
const FT = load();
const clean = (s) => plain(FT.settings.clean(s));

test('missing or unknown settings fall back to the defaults', () => {
  assert.deepEqual(clean({}), plain(FT.settings.DEFAULTS));
  assert.equal(clean({ nonsense: 1 }).nonsense, undefined);
});

test('numbers are coerced and kept in range; anything else falls back', () => {
  assert.equal(clean({ durationMin: '<img src=x onerror=alert(1)>' }).durationMin, 5);
  assert.equal(clean({ durationMin: '7' }).durationMin, 7);
  assert.equal(clean({ durationMin: 99 }).durationMin, 5);
  assert.equal(clean({ fontSize: 'big' }).fontSize, 1.6);
});

test('choices accept only their known values', () => {
  assert.equal(clean({ theme: '"><script>' }).theme, 'system');
  assert.equal(clean({ theme: 'dark' }).theme, 'dark');
  assert.equal(clean({ errorMode: 'stop' }).errorMode, 'stop');
  assert.equal(clean({ errorStyle: 'loud' }).errorStyle, 'clear');
});

test('text and lists keep their type', () => {
  assert.deepEqual(clean({ macros: ['th', 7, 'qu', '<b>'] }).macros, ['th', 'qu']);
  assert.equal(clean({ layoutText: 42 }).layoutText, '');
  assert.equal(clean({ showTimer: 'yes' }).showTimer, true);
});

test('a daily-training definition keeps known steps only, with sane minutes', () => {
  const def = clean({ programme: { name: 'Mine', steps: [
    { type: 'relaxed', minutes: '4', enabled: true }, { type: 'evil<script>', minutes: 3, enabled: true },
    { type: 'bursts', minutes: 500, enabled: 'no' }] } }).programme;
  assert.deepEqual(def.steps.map((s) => s.type), ['relaxed', 'bursts']);
  assert.equal(def.steps[0].minutes, 4);
  assert.equal(def.steps[1].minutes, 30);
  assert.equal(def.steps[1].enabled, true);
  assert.equal(clean({ programme: { steps: 'x' } }).programme, null);
});

test('a saved daily-training run with an unknown step is dropped', () => {
  const run = FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).toJSON();
  run.def.steps[1].type = 'nope';
  assert.equal(clean({ programmeRun: run }).programmeRun, null);
  const good = FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).toJSON();
  assert.deepEqual(clean({ programmeRun: good }).programmeRun, plain(good));
});

test('a saved run is cleaned like a definition, and refused when its place is out of range', () => {
  const run = FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).toJSON();
  run.def.steps[0].minutes = 45;
  assert.equal(clean({ programmeRun: run }).programmeRun.def.steps[0].minutes, 30);
  for (const broken of [{ index: 99 }, { index: -2 }, { day: 'x' }, { results: [{ type: 'nope' }] }]) {
    assert.equal(clean({ programmeRun: Object.assign({}, FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).toJSON(), broken) }).programmeRun, null, JSON.stringify(broken));
  }
});

test('a benchmark set begun keeps its id, next trial and day; anything else drops it', () => {
  const begun = { set: 'set-mk2', trial: 2, day: 7 };
  assert.deepEqual(clean({ benchmarkRun: Object.assign({ extra: '<b>' }, begun) }).benchmarkRun, begun);
  assert.deepEqual(clean({ benchmarkRun: Object.assign({}, begun, { trial: '3', day: '8' }) }).benchmarkRun, { set: 'set-mk2', trial: 3, day: 8 });
  for (const broken of ['x', 7, { set: '' }, { set: 5 }, { trial: 0 }, { trial: 4 }, { trial: 2.5 }, { day: 'x' }, { day: null }]) {
    const run = typeof broken === 'object' ? Object.assign({}, begun, broken) : broken;
    assert.equal(clean({ benchmarkRun: run }).benchmarkRun, null, JSON.stringify(broken));
  }
});

test('a step’s weekdays are kept as distinct local weekdays in order; none, all seven or anything else means every day', () => {
  const daysOf = (days) => clean({ programme: { steps: [{ type: 'bursts', minutes: 3, enabled: true, days }] } }).programme.steps[0].days;
  assert.deepEqual(daysOf([4, 1, 4]), [1, 4]);
  assert.deepEqual(daysOf(['1', 2.5, 7, -1, '<b>', 0]), [0, 1]);
  for (const everyDay of [undefined, [], [0, 1, 2, 3, 4, 5, 6], 'Mon', [9]]) assert.equal(daysOf(everyDay), undefined, JSON.stringify(everyDay));
});

test('accepted or dismissed suggestions keep a known rule and a mark of its shape each, the latest of each rule', () => {
  const records = clean({ handledSuggestions: [{ rule: 'more-prose', mark: 3 }, { rule: '<b>', mark: 4 }, { rule: 'more-prose', mark: 5 },
    { rule: 'lighter-day', mark: 7 }, null, { rule: 'more-targeted', mark: ['pair:t>d', 3] }, { rule: 'more-targeted', mark: ['sequence:nt'], extra: 1 },
    { rule: 'lighter-day', mark: 'run-1' }, { rule: 'bursts-twice-weekly', mark: 'x' }] }).handledSuggestions;
  assert.deepEqual(records, [{ rule: 'more-prose', mark: 5 }, { rule: 'more-targeted', mark: ['sequence:nt'] }, { rule: 'lighter-day', mark: 'run-1' }]);
  assert.deepEqual(clean({ handledSuggestions: 'x' }).handledSuggestions, []);
});

test('a lighter day is a whole day number, or none', () => {
  assert.equal(clean({ lighterDay: 20000 }).lighterDay, 20000);
  for (const none of ['20000', 2.5, null, undefined]) assert.equal(clean({ lighterDay: none }).lighterDay, null, String(none));
});
