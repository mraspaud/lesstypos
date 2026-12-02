'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: "Am I improving?" Each measure that does not move with the
// vocabulary level gets a trend over its daily values, the change per week
// (Theil–Sen) with a bootstrap interval over days, and a verdict.

const FT = load();
const D = (d, h = 9) => new Date(2026, 0, d, h).getTime();   // local time: days are local days
const relaxedOn = (d, fields) => Object.assign({ type: 'relaxed', startedAt: D(d), words: 200, wpm: 57, firstAttemptAccuracy: 0.97 }, fields);
// One relaxed exercise a day with `field` at each value, from day 1; null: no exercise that day.
const daily = (field, values) => values.map((v, i) => (v == null ? null : relaxedOn(i + 1, { [field]: v }))).filter(Boolean);
const measure = (history, name) => plain(FT.progress.improving(history)).find((m) => m.measure === name);

test('common-pair time falling day by day is improving, by its change per week', () => {
  const m = measure(daily('commonPairMs', [180, 177, 174, 171, 168, 165]), 'commonPairMs');
  assert.equal(m.verdict, 'improving');
  assert.equal(m.trend.perWeek, -21);
  assert.deepEqual([m.trend.low, m.trend.high], [-21, -21]);
  assert.deepEqual([m.from, m.to, m.days.length], [180, 165, 6]);
});

test('common-pair time rising day by day is worse', () => {
  assert.equal(measure(daily('commonPairMs', [160, 163, 166, 169, 172, 175]), 'commonPairMs').verdict, 'worse');
});

test('common-pair time going up and down is steady: its interval holds no change', () => {
  const m = measure(daily('commonPairMs', [170, 180, 168, 178, 172, 176, 170]), 'commonPairMs');
  assert.equal(m.verdict, 'steady');
  assert.ok(m.trend.low < 0 && m.trend.high > 0, JSON.stringify(m.trend));
});

test('fewer than 5 days are not enough data for a trend', () => {
  const m = measure(daily('commonPairMs', [180, 170, 160, 150]), 'commonPairMs');
  assert.equal(m.verdict, 'not-enough');
  assert.equal(m.trend, null);
  assert.equal(m.days.length, 4);
});
