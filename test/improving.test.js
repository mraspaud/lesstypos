'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { typeCorrectly } = require('./helpers/typing');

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

test('an interval that reaches no change is steady, even with the estimate on the good side', () => {
  const m = measure(daily('effort', [3, 3, 3, 2, 2, 2]), 'effort');   // ratings tie often, so many resampled slopes are 0
  assert.ok(m.trend.perWeek < 0);
  assert.equal(m.trend.high, 0);
  assert.equal(m.verdict, 'steady');
});

test('fewer than 5 days are not enough data for a trend', () => {
  const m = measure(daily('commonPairMs', [180, 170, 160, 150]), 'commonPairMs');
  assert.equal(m.verdict, 'not-enough');
  assert.equal(m.trend, null);
  assert.equal(m.days.length, 4);
});

test('a measure with days missing is judged by calendar days, not by the days it has', () => {
  const values = [199, 198, null, null, 195, null, null, 192, 191, null, null, 188];   // −1 ms a day where measured
  const m = measure(daily('commonPairMs', values), 'commonPairMs');
  assert.equal(m.days.length, 6);
  assert.equal(m.trend.perWeek, -7);
});

test('the trend reads the latest 21 days with a value, so it says how things go lately', () => {
  const values = [...Array.from({ length: 10 }, (_, i) => 300 - 10 * i), ...Array.from({ length: 21 }, (_, i) => 170 + (i % 2 ? 4 : -4))];
  const m = measure(daily('commonPairMs', values), 'commonPairMs');
  assert.equal(FT.progress.TREND_DAYS, 21);
  assert.equal(m.days.length, 21);
  assert.deepEqual([m.from, m.verdict], [166, 'steady']);
});

test('the bootstrap interval is the same each time it is computed', () => {
  const history = daily('commonPairMs', [170, 180, 168, 178, 172, 176, 170]);
  assert.deepEqual(measure(history, 'commonPairMs').trend, measure(history, 'commonPairMs').trend);
});

test('relaxed effort falling at the same speed is improving, with the speed steady beside it', () => {
  const history = [3.4, 3.1, 2.8, 2.6, 2.3, 2.0].map((effort, i) => relaxedOn(i + 1, { effort, wpm: [57, 58, 56, 57, 58, 56][i] }));
  const m = measure(history, 'effort');
  assert.equal(m.verdict, 'improving');
  assert.deepEqual([m.from, m.to], [3.4, 2.0]);
  assert.equal(m.speed.measure, 'speed');
  assert.equal(m.speed.verdict, 'steady');
  assert.deepEqual([m.speed.from, m.speed.to], [57, 56]);
});

test('relaxed effort counts only rated days and comparable relaxed practice', () => {
  const history = [
    ...[3, 3, 2, 2, 2].map((effort, i) => relaxedOn(i + 1, { effort })),
    relaxedOn(6, { effort: null }),
    relaxedOn(7, { effort: 5, words: 20 }),                  // too short to compare
    { type: 'bursts', startedAt: D(8), words: 200, wpm: 90, effort: 5 },
  ];
  const m = measure(history, 'effort');
  assert.equal(m.days.length, 5);
  assert.equal(m.speed.days.length, 6);
});

test('a growing vocabulary in use is improving, from where each day of relaxed practice left it', () => {
  const history = [200, 212, 225, 238, 252, 266].flatMap((frontier, i) => [
    relaxedOn(i + 1, { frontier: frontier - 5 }),
    Object.assign(relaxedOn(i + 1, { frontier }), { startedAt: D(i + 1, 18) }),
  ]);
  const m = measure(history, 'vocabulary');
  assert.equal(m.verdict, 'improving');
  assert.deepEqual([m.from, m.to, m.days.length], [200, 266, 6]);
});

test('a vocabulary fixed by hand is not a trend of yours', () => {
  const fixed = { action: 'manual' };
  const history = [200, 210, 220, 230, 240].map((frontier, i) => relaxedOn(i + 1, { frontier }))
    .concat(relaxedOn(6, { frontier: 1000, vocabularyDecision: fixed }), { type: 'bursts', startedAt: D(7), frontier: 1000 });
  assert.equal(measure(history, 'vocabulary').to, 240);
});

// A complete benchmark set: 3 full one-minute trials on day d.
const benchmarkSet = (set, d, trials) => trials.map((wpm, i) => ({ type: 'benchmark', benchmarkSet: set, startedAt: D(d, 10 + i), wpm, firstAttemptAccuracy: 0.98, durationMs: 60000, plannedMs: 60000 }));

test('the benchmark trend is over the medians of complete sets, one value a day', () => {
  const history = [
    ...[60, 61, 62, 63, 64].flatMap((wpm, i) => benchmarkSet('s' + i, 1 + 7 * i, [wpm - 2, wpm, wpm + 3])),
    ...benchmarkSet('again', 29, [70, 70, 70]),                        // a second set on the last day
    ...benchmarkSet('short', 36, [90, 90]),                            // incomplete
  ];
  const m = measure(history, 'benchmark');
  assert.deepEqual(m.days.map((p) => p.value), [60, 61, 62, 63, 67]);
  assert.equal(m.verdict, 'improving');
});

test('without a complete benchmark set, the benchmark has no days', () => {
  const m = measure(daily('commonPairMs', [180, 177, 174, 171, 168]).concat(benchmarkSet('short', 6, [70, 71])), 'benchmark');
  assert.deepEqual([m.days.length, m.verdict], [0, 'not-enough']);
});

// Thousands of resamples per measure: the trainer works them out once per
// exercise added, not each time Progress is drawn.
test('the trainer works the trends out once per change of the history', () => {
  const tr = FT.trainer.create({ seed: 3 });
  const finishOne = () => {
    const { words, t } = typeCorrectly(FT, tr.newExercise({ type: 'relaxed' }).words.slice(0, 20));
    tr.finish({ type: 'relaxed', startedAt: D(1), durationMs: t, words });
  };
  finishOne();
  const first = tr.improving();
  assert.equal(tr.improving(), first);
  finishOne();
  assert.notEqual(tr.improving(), first);
});

// Functionality: the sentences of "Am I improving?" (FT.fmt), plain and
// never claiming more than the intervals allow.
const days = (n) => Array.from({ length: n }, (_, i) => ({ day: 'd' + i, dayNumber: i, value: 0 }));
// A measure's entry as FT.progress.improving gives it: verdict, n days, from → to, and the change per week [estimate, low, high].
function entry(name, verdict, { n = 6, from = 0, to = 0, change = [0, 0, 0], speed } = {}) {
  const trend = verdict === 'not-enough' ? null : { perWeek: change[0], low: change[1], high: change[2] };
  return Object.assign({ measure: name, verdict, days: days(n), from, to, trend }, speed ? { speed } : {});
}

test('a measure with a trend says where it went, its change per week with the interval, and its verdict', () => {
  assert.equal(FT.fmt.improvingLine(entry('commonPairMs', 'improving', { from: 178.4, to: 160.2, change: [-12.3, -20.4, -3.1] })),
    'Common-pair time: 178 → 160 ms on 6 days, −12 ms a week (−20 to −3): improving.');
  assert.equal(FT.fmt.improvingLine(entry('vocabulary', 'steady', { from: 200, to: 210, change: [4, -2, 30] })),
    'Vocabulary in use: 200 → 210 words on 6 days, +4 words a week (−2 to +30): steady.');
  assert.equal(FT.fmt.improvingLine(entry('benchmark', 'worse', { from: 60, to: 55, change: [-1.24, -2, -0.5] })),
    'Benchmark: 60 → 55 WPM on 6 days, −1.2 WPM a week (−2.0 to −0.5): worse.');
});

test('relaxed effort is given with relaxed speed beside it', () => {
  const speed = entry('speed', 'steady', { from: 57.2, to: 56.8, change: [-0.2, -1.5, 1.1] });
  assert.equal(FT.fmt.improvingLine(entry('effort', 'improving', { from: 3.3, to: 2.0, change: [-1.42, -2.2, -0.6], speed })),
    'Relaxed effort: 3.3 → 2.0 on 6 days, −1.4 a week (−2.2 to −0.6): improving; relaxed speed 57 → 57 WPM, steady.');
});

test('a measure without a trend says how many days it has of the 5 it needs', () => {
  assert.equal(FT.fmt.improvingLine(entry('commonPairMs', 'not-enough', { n: 3, from: 170, to: 160 })), 'Common-pair time: 3 of 5 days so far.');
  assert.equal(FT.fmt.improvingLine(entry('vocabulary', 'not-enough', { n: 0 })), 'Vocabulary in use: no days yet.');
  assert.equal(FT.fmt.improvingLine(entry('benchmark', 'not-enough', { n: 0 })), 'Benchmark: no complete set yet.');
});

// The four measures with these verdicts (speed: relaxed speed's verdict).
function verdicts({ commonPairMs = 'steady', effort = 'steady', speed = 'steady', vocabulary = 'steady', benchmark = 'not-enough' } = {}) {
  return [entry('commonPairMs', commonPairMs), entry('effort', effort, { speed: entry('speed', speed) }), entry('vocabulary', vocabulary),
    entry('benchmark', benchmark, { n: benchmark === 'not-enough' ? 0 : 6 })];
}
const headline = (v) => FT.fmt.improvingHeadline(verdicts(v));

test('the headline says yes with what improved, and that speed is steady while the vocabulary grows', () => {
  assert.equal(headline({ commonPairMs: 'improving', effort: 'improving', vocabulary: 'improving' }),
    'Yes, in what can be measured: common letter pairs are faster, typing feels easier at about the same speed and you use more words. ' +
    'Speed itself is steady while the vocabulary grows.');
});

test('the headline names what got worse beside what improved', () => {
  assert.equal(headline({ commonPairMs: 'improving', benchmark: 'worse' }), 'In part: common letter pairs are faster, but your benchmark is slower.');
  assert.equal(headline({ effort: 'worse', vocabulary: 'worse' }), 'Not lately: typing feels harder and you use fewer words.');
});

test('relaxed speed is named on its own where effort did not improve', () => {
  assert.equal(headline({ speed: 'improving' }), 'Yes, in what can be measured: relaxed typing is faster.');
  assert.equal(headline({ effort: 'improving', speed: 'improving' }), 'Yes, in what can be measured: typing feels easier and faster.');
  assert.equal(headline({ speed: 'worse' }), 'Not lately: relaxed typing is slower.');
  assert.equal(headline({ speed: 'worse', vocabulary: 'improving' }), 'Yes, in what can be measured: you use more words. Speed is lower while the vocabulary grows.');
});

test('without a clear change the headline says so, and without any trend that it needs 5 days', () => {
  assert.equal(headline({}), 'No clear change yet in what can be measured.');
  const history = [1, 2, 3].map((d) => relaxedOn(d, { commonPairMs: 170, effort: 2, frontier: 200 }));
  assert.equal(FT.fmt.improvingHeadline(FT.progress.improving(history)), 'Not enough data yet: a trend needs 5 days of practice.');
});

test('without a complete benchmark set, a nudge to take one', () => {
  assert.equal(FT.fmt.benchmarkNudge(verdicts()), 'No benchmark yet: take one from Train (3 × 1 min) for a yardstick that does not move with the vocabulary.');
  assert.equal(FT.fmt.benchmarkNudge(verdicts({ benchmark: 'steady' })), '');
});

test('the trends are not causes: the causal comparison is one link away', () => {
  assert.equal(FT.fmt.trendsNotCauses('<button>Is training helping?</button>'),
    'These are trends, not causes. For what training itself does, see <button>Is training helping?</button>');
});

test('an improving history reads as yes', () => {
  const history = [180, 176, 171, 168, 165, 160].map((commonPairMs, i) => relaxedOn(i + 1, { commonPairMs, effort: 3, frontier: 200 }));
  assert.equal(FT.fmt.improvingHeadline(FT.progress.improving(history)), 'Yes, in what can be measured: common letter pairs are faster.');
});
