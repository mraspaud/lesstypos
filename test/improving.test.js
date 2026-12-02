'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { near } = require('./helpers/assert');

// Functionality: "Am I improving?" Each measure gets its daily values over a
// window that ends today, the change per week (Theil–Sen) and a verdict from
// the Mann–Kendall trend test; the vocabulary in use is described as it
// moved. The headline names only what the tests show, all of them together
// (Holm) before it says yes.

const FT = load();
const D = (d, h = 9) => new Date(2026, 0, d, h).getTime();   // local time: days are local days
const relaxedOn = (d, fields) => Object.assign({ type: 'relaxed', startedAt: D(d), words: 200, wpm: 57, firstAttemptAccuracy: 0.97, effort: 2 }, fields);
// One relaxed exercise a day with `field` at each value, from day 1; null: no exercise that day.
const daily = (field, values) => values.map((v, i) => (v == null ? null : relaxedOn(i + 1, { [field]: v }))).filter(Boolean);
const lastDay = (history) => Math.max(...history.map((h) => h.startedAt));
// What "Am I improving?" says on the evening of the last day of the history, unless `now` is given.
const report = (history, now = lastDay(history)) => plain(FT.progress.improving(history, now));
const measure = (history, name, now) => report(history, now).measures.find((m) => m.measure === name);
const speedOf = (history, now) => measure(history, 'effort', now).speed;

// ---------- a verdict per measure ----------
test('common-pair time falling day by day is improving, with its change per week', () => {
  const m = measure(daily('commonPairMs', [180, 177, 174, 171, 168, 165]), 'commonPairMs');
  assert.equal(m.verdict, 'improving');
  assert.equal(m.perWeek, -21);
  assert.deepEqual([m.from, m.to, m.days.length, m.since], [180, 165, 6, '2026-01-01']);
});

test('common-pair time rising day by day is worse', () => {
  assert.equal(measure(daily('commonPairMs', [160, 163, 166, 169, 172, 175]), 'commonPairMs').verdict, 'worse');
});

test('common-pair time going up and down shows no clear change', () => {
  assert.equal(measure(daily('commonPairMs', [170, 180, 168, 178, 172, 176, 170]), 'commonPairMs').verdict, 'no-clear-change');
});

test('fewer than 5 days are not enough data for a verdict', () => {
  const m = measure(daily('commonPairMs', [180, 170, 160, 150]), 'commonPairMs');
  assert.deepEqual([m.verdict, m.perWeek, m.days.length], ['not-enough', null, 4]);
});

// The exact one-sided p-value of 6 days with k values out of order is the
// share of the 720 orderings with at most k inversions: 6 / 720 for one,
// 20 / 720 (above 2.5%) for two.
test('a verdict needs 2.5% or less in its direction, on either side of better', () => {
  const oneSwap = [50, 52, 51, 53, 54, 55], twoSwaps = [50, 52, 51, 54, 53, 55];
  assert.equal(speedOf(daily('wpm', oneSwap)).verdict, 'improving');
  assert.equal(speedOf(daily('wpm', twoSwaps)).verdict, 'no-clear-change');
  assert.equal(measure(daily('commonPairMs', oneSwap.map((x) => 250 - x)), 'commonPairMs').verdict, 'improving');
  assert.equal(measure(daily('commonPairMs', twoSwaps.map((x) => 250 - x)), 'commonPairMs').verdict, 'no-clear-change');
});

test('a measure with days missing is measured by calendar days, not by the days it has', () => {
  const values = [199, 198, null, null, 195, null, null, 192, 191, null, null, 188];   // −1 ms a day where measured
  const m = measure(daily('commonPairMs', values), 'commonPairMs');
  assert.equal(m.days.length, 6);
  assert.equal(m.perWeek, -7);
});

// ---------- the window ends today ----------
test('the trend reads the last 21 calendar days up to today', () => {
  const values = [...Array.from({ length: 9 }, (_, i) => 300 - 10 * i), ...Array.from({ length: 21 }, (_, i) => 170 + (i % 2 ? 4 : -4))];
  const history = daily('commonPairMs', values);
  const m = measure(history, 'commonPairMs');
  assert.deepEqual([m.days.length, m.since, m.windowDays, m.verdict], [21, '2026-01-10', 21, 'no-clear-change']);
  assert.equal(measure(history, 'commonPairMs', D(45)).days.length, 6);       // days 25 to 30
  assert.equal(measure(history, 'commonPairMs', D(60)).days.length, 0);
});

// ---------- relaxed effort, with relaxed speed beside it ----------
test('tied effort ratings with a clear fall are improving, and ratings going up and down are not', () => {
  assert.equal(measure(daily('effort', [4, 4, 3, 3, 3, 2, 2, 2]), 'effort').verdict, 'improving');
  assert.equal(measure(daily('effort', [3, 2, 3, 3, 2, 3, 2, 3]), 'effort').verdict, 'no-clear-change');
});

test('relaxed effort is the mean rating of each day', () => {
  const history = [relaxedOn(1, { effort: 1 }), relaxedOn(1, { effort: 2 }), relaxedOn(1, { effort: 4 }), ...[2, 3, 4, 5].map((d) => relaxedOn(d))];
  near(measure(history, 'effort').from, 7 / 3);
});

test('relaxed speed rising is improving: higher is better', () => {
  assert.equal(speedOf(daily('wpm', [50, 51, 52, 53, 54, 55])).verdict, 'improving');
});

test('effort and speed come from the same rated, comparable relaxed practice, never while the vocabulary is fixed by hand', () => {
  const history = [
    ...[3, 3, 2, 2, 2].map((effort, i) => relaxedOn(i + 1, { effort })),
    relaxedOn(6, { effort: null, wpm: 99 }),                                    // not rated
    relaxedOn(7, { effort: 5, words: 20 }),                                     // too short to compare
    relaxedOn(8, { effort: 5, wpm: 99, vocabularyDecision: { action: 'manual' } }),
    { type: 'bursts', startedAt: D(9), words: 200, wpm: 90, effort: 5 },
  ];
  const m = measure(history, 'effort');
  assert.deepEqual([m.days.length, m.speed.days.length, m.speed.to], [5, 5, 57]);
});

test('speed is the same only when its whole interval lies within 2 WPM a week either way', () => {
  const flat = Array.from({ length: 14 }, (_, i) => 57 + [0.3, -0.2, 0.1, -0.3, 0.2, 0][i % 6]);
  assert.equal(speedOf(daily('wpm', flat)).sameSpeed, true);
  assert.equal(speedOf(daily('wpm', [54, 56, 61, 57, 57, 58])).sameSpeed, false);   // too few days to tell
  assert.equal(speedOf(daily('wpm', flat.map((x, i) => x + i))).sameSpeed, false);  // 7 WPM a week
  assert.equal(speedOf(daily('wpm', flat.map((x, i) => x - i))).sameSpeed, false);
});

// ---------- the vocabulary in use, described ----------
const step = (action, from, to) => ({ action, from, to });
test('the vocabulary in use is described by where it went and its steps up and down, without a verdict', () => {
  const history = [
    relaxedOn(1, { frontier: 220, vocabularyDecision: step('hold', 220, 220) }),
    relaxedOn(2, { frontier: 242, vocabularyDecision: step('advance', 220, 242) }),
    relaxedOn(3, { frontier: 242, vocabularyDecision: { action: 'wait', frontier: 242 } }),
    relaxedOn(4, { frontier: 266, vocabularyDecision: step('advance', 242, 266) }),
  ];
  const m = measure(history, 'vocabulary');
  assert.deepEqual([m.from, m.to, m.up, m.down, m.since, m.verdict], [220, 266, 2, 0, '2026-01-01', undefined]);
});

test('each day of the vocabulary is where that day’s last relaxed exercise left it', () => {
  const history = [
    relaxedOn(1, { frontier: 220, vocabularyDecision: step('hold', 220, 220) }),
    relaxedOn(1, { startedAt: D(1, 18), frontier: 242, vocabularyDecision: step('advance', 220, 242) }),
    relaxedOn(2, { frontier: 266, vocabularyDecision: step('advance', 242, 266) }),
  ];
  assert.deepEqual(measure(history, 'vocabulary').days.map((p) => p.value), [242, 266]);
});

test('the vocabulary is described from where it was last set by hand: fixed, or released', () => {
  const fixed = [
    relaxedOn(1, { frontier: 200, vocabularyDecision: step('hold', 200, 200) }),
    relaxedOn(2, { frontier: 3000, vocabularyDecision: { action: 'manual', frontier: 3000 } }),
    relaxedOn(3, { frontier: 2700, vocabularyDecision: step('retreat', 3000, 2700) }),            // released at 3000
    relaxedOn(4, { frontier: 2450, vocabularyDecision: step('retreat', 2700, 2450) }),
  ];
  assert.deepEqual((({ from, to, up, down }) => [from, to, up, down])(measure(fixed, 'vocabulary')), [2700, 2450, 0, 1]);
  const setBetween = [                                                                             // fixed and released between two exercises
    relaxedOn(1, { frontier: 200, vocabularyDecision: step('hold', 200, 200) }),
    relaxedOn(2, { frontier: 3000, vocabularyDecision: step('hold', 3000, 3000) }),
    relaxedOn(3, { frontier: 2700, vocabularyDecision: step('retreat', 3000, 2700) }),
  ];
  assert.deepEqual((({ from, to }) => [from, to])(measure(setBetween, 'vocabulary')), [3000, 2700]);
});

// ---------- the benchmark ----------
// A complete benchmark set: 3 full one-minute trials on day d.
const benchmarkSet = (set, d, trials) => trials.map((wpm, i) => ({ type: 'benchmark', benchmarkSet: set, startedAt: D(d, 10 + i), wpm, firstAttemptAccuracy: 0.98, durationMs: 60000, plannedMs: 60000 }));

test('the benchmark trend is over the medians of complete sets, one value a day, in the last 8 weeks', () => {
  const weekly = [40, 41, 60, 61, 62, 63, 64, 65, 66, 67];             // days 1, 8, … 64: the first two before the 8 weeks
  const history = [
    ...weekly.flatMap((wpm, i) => benchmarkSet('s' + i, 1 + 7 * i, [wpm - 2, wpm, wpm + 3])),
    ...benchmarkSet('again', 64, [71, 71, 71]),                         // a second set on the last day
    ...benchmarkSet('short', 64, [90, 90]),                             // incomplete
  ];
  const m = measure(history, 'benchmark');
  assert.equal(m.windowDays, 56);
  assert.deepEqual(m.days.map((p) => p.value), [60, 61, 62, 63, 64, 65, 66, 69]);
  assert.equal(m.verdict, 'improving');
});

test('a benchmark is taken once there is a complete set, also outside the window', () => {
  const none = report(daily('commonPairMs', [180, 177, 174, 171, 168]).concat(benchmarkSet('short', 6, [70, 71])));
  assert.deepEqual([none.measures[3].days.length, none.headline.benchmarkTaken], [0, false]);
  const old = report(benchmarkSet('a', 1, [60, 61, 62]).concat(relaxedOn(80)));
  assert.deepEqual([old.measures[3].days.length, old.headline.benchmarkTaken], [0, true]);
});

// ---------- the headline, as a structure FT.fmt words ----------
// One relaxed exercise a day for n days, with fields(i) on day i + 1.
const days = (n, fields) => Array.from({ length: n }, (_, i) => relaxedOn(i + 1, fields(i)));
const falling = (i) => 200 - 5 * i;
const threeSwaps = [50, 52, 51, 54, 53, 56, 55];   // one-sided p 76 / 5040: 3.0% both ways, over Holm's second bar of 2.5%
const noise = [170, 180, 168, 178, 172, 176, 170];
const headline = (history) => report(history).headline;

test('the headline says what all the tests show together (Holm)', () => {
  const h = headline(days(7, (i) => ({ commonPairMs: falling(i), wpm: threeSwaps[i] })));
  assert.deepEqual([h.level, h.improving, h.worse], ['together', ['commonPairMs'], []]);
});

test('what one test shows alone, but not all of them together, is said apart', () => {
  const h = headline(days(7, (i) => ({ commonPairMs: noise[i], wpm: threeSwaps[i] })));
  assert.deepEqual([h.level, h.improving, h.worse], ['alone', ['speed'], []]);
});

test('without a change the headline has none, and without 5 days it has not enough data', () => {
  assert.equal(headline(days(7, (i) => ({ commonPairMs: noise[i] }))).level, 'none');
  assert.equal(headline(days(4, (i) => ({ commonPairMs: falling(i) }))).level, 'not-enough');
});

test('easier at about the same speed: effort falls while speed is credibly the same', () => {
  const flat = [0.3, -0.2, 0.1, -0.3, 0.2, 0];
  const h = headline(days(14, (i) => ({ effort: 4 - Math.floor(i / 5), wpm: 57 + flat[i % 6] })));
  assert.deepEqual([h.level, h.improving, h.effortAtSameSpeed], ['together', ['effort'], true]);
});

const grows = (i) => ({ frontier: 200 + 10 * i, vocabularyDecision: step(i ? 'advance' : 'hold', 200 + 10 * (i ? i - 1 : 0), 200 + 10 * i) });
test('a vocabulary that grew with no step down, with the speed the same beside it', () => {
  const flat = [0.3, -0.2, 0.1, -0.3, 0.2, 0];
  const h = headline(days(14, (i) => Object.assign(grows(i), { wpm: 57 + flat[i % 6] })));
  assert.deepEqual([h.vocabulary, h.speedAsVocabularyGrows, h.effortAtSameSpeed], ['grew', 'same', false]);
});

test('lower speed while the vocabulary grows is said beside it, not as worse', () => {
  const h = headline(days(8, (i) => Object.assign(grows(i), { wpm: 60 - i })));
  assert.deepEqual([h.worse, h.vocabulary, h.speedAsVocabularyGrows], [[], 'grew', 'lower']);
});

test('a vocabulary that went both up and down neither grew nor shrank', () => {
  const upAndDown = [step('hold', 200, 200), step('advance', 200, 220), step('retreat', 220, 200), step('advance', 200, 220)];
  const h = headline(upAndDown.map((d, i) => relaxedOn(i + 1, { frontier: d.to, vocabularyDecision: d })));
  assert.equal(h.vocabulary, null);
  const down = [step('hold', 220, 220), step('retreat', 220, 200)];
  assert.equal(headline(down.map((d, i) => relaxedOn(i + 1, { frontier: d.to, vocabularyDecision: d }))).vocabulary, 'shrank');
});

// ---------- the sentences (FT.fmt), plain and calm ----------
const SINCE = new Date(2026, 0, 1).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
// A measure's entry as FT.progress.improving gives it, on n days from 1 Jan.
function entry(name, verdict, { n = 6, from = 0, to = 0, perWeek = 0, windowDays = 21, speed, up, down } = {}) {
  const days = Array.from({ length: n }, (_, i) => ({ day: '2026-01-0' + (i + 1), dayNumber: i, value: 0 }));
  return Object.assign({ measure: name, verdict, days, since: n ? '2026-01-01' : null, from, to, perWeek: verdict === 'not-enough' ? null : perWeek, windowDays },
    speed ? { speed } : {}, up != null ? { up, down } : {});
}
const line = (...args) => FT.fmt.improvingLine(entry(...args));

test('a tested measure says since when, where it went, its change per week and its verdict', () => {
  assert.equal(line('commonPairMs', 'improving', { from: 186.4, to: 160.2, perWeek: -14.4 }), `Common-pair time since ${SINCE}: 186 → 160 ms on 6 days, −14 ms a week: improving.`);
  assert.equal(line('benchmark', 'no-clear-change', { from: 60, to: 61, perWeek: 0.84, windowDays: 56 }), `Benchmark since ${SINCE}: 60 → 61 WPM on 6 days, +0.8 WPM a week: no clear change.`);
  assert.equal(line('commonPairMs', 'worse', { from: 160, to: 170, perWeek: 4 }), `Common-pair time since ${SINCE}: 160 → 170 ms on 6 days, +4 ms a week: worse.`);
});

test('relaxed effort is given with relaxed speed beside it', () => {
  const speed = entry('speed', 'no-clear-change', { from: 54.4, to: 57.6, perWeek: 1.6 });
  assert.equal(line('effort', 'improving', { from: 3.33, to: 2, perWeek: -1.33, speed }),
    `Relaxed effort since ${SINCE}: 3.3 → 2.0 on 6 days, −1.3 a week: improving; relaxed speed 54 → 58 WPM, +1.6 WPM a week: no clear change.`);
});

test('a measure without a verdict says how many days it has in its window', () => {
  assert.equal(line('commonPairMs', 'not-enough', { n: 3 }), 'Common-pair time: 3 days in the last 3 weeks; a verdict needs 5.');
  assert.equal(line('benchmark', 'not-enough', { n: 0, windowDays: 56 }), 'Benchmark: none in the last 8 weeks.');
});

test('the vocabulary in use is described by its steps, without a verdict', () => {
  assert.equal(line('vocabulary', undefined, { from: 220, to: 266, up: 2, down: 0 }), `Vocabulary in use since ${SINCE}: 220 → 266 words, 2 steps up, none down.`);
  assert.equal(line('vocabulary', undefined, { from: 266, to: 242, up: 0, down: 1 }), `Vocabulary in use since ${SINCE}: 266 → 242 words, no step up, 1 step down.`);
  assert.equal(line('vocabulary', undefined, { n: 0, up: 0, down: 0 }), 'Vocabulary in use: no relaxed practice in the last 3 weeks.');
});

const said = (o) => FT.fmt.improvingHeadline(Object.assign({ level: 'together', improving: [], worse: [], effortAtSameSpeed: false, vocabulary: null, speedAsVocabularyGrows: null, benchmarkTaken: true }, o));
test('the headline says yes, in part or not lately with what all the tests show together', () => {
  assert.equal(said({ improving: ['commonPairMs', 'effort'], effortAtSameSpeed: true }),
    'Yes, in what can be measured: common letter pairs are faster and typing feels easier at about the same speed.');
  assert.equal(said({ improving: ['commonPairMs'], worse: ['benchmark'] }), 'In part: common letter pairs are faster, but your benchmark is slower.');
  assert.equal(said({ worse: ['effort', 'speed'] }), 'Not lately: typing feels harder and relaxed typing is slower.');
});

test('what one test shows alone is only a perhaps', () => {
  assert.equal(said({ level: 'alone', improving: ['speed'] }), 'Perhaps: relaxed typing is faster, though not clearly once all the measures are weighed together.');
});

test('without a change, or without enough days, the headline says so', () => {
  assert.equal(said({ level: 'none' }), 'No clear change yet in what can be measured.');
  assert.equal(said({ level: 'not-enough' }), 'Not enough data yet: a verdict needs 5 days of practice in the last 3 weeks.');
});

test('the vocabulary is said as it moved, with the speed beside it where that is credible', () => {
  assert.equal(said({ level: 'none', vocabulary: 'grew', speedAsVocabularyGrows: 'same' }), 'No clear change yet in what can be measured. You use more words, at about the same speed.');
  assert.equal(said({ improving: ['commonPairMs'], vocabulary: 'grew', speedAsVocabularyGrows: 'lower' }),
    'Yes, in what can be measured: common letter pairs are faster. You use more words, at a lower speed.');
  assert.equal(said({ level: 'none', vocabulary: 'grew' }), 'No clear change yet in what can be measured. You use more words.');
  assert.equal(said({ level: 'none', vocabulary: 'shrank' }), 'No clear change yet in what can be measured. You use fewer words.');
});

test('a nudge to take a benchmark only until the first complete set', () => {
  assert.equal(FT.fmt.benchmarkNudge({ benchmarkTaken: false }), 'No benchmark yet: take one from Train (3 × 1 min) for a yardstick that does not move with the vocabulary.');
  assert.equal(FT.fmt.benchmarkNudge({ benchmarkTaken: true }), '');
  const twoSets = report([...benchmarkSet('a', 1, [60, 61, 62]), ...benchmarkSet('b', 8, [61, 62, 63])]);
  assert.equal(FT.fmt.benchmarkNudge(twoSets.headline), '');                                  // 2 days, no verdict yet
});

test('the trends are not causes: the causal comparison is one link away', () => {
  assert.equal(FT.fmt.trendsNotCauses('<button>Is training helping?</button>'),
    'These are trends, not causes. For what training itself does, see <button>Is training helping?</button>');
});

test('an improving history reads as yes', () => {
  const history = days(7, (i) => ({ commonPairMs: falling(i) }));
  assert.equal(FT.fmt.improvingHeadline(report(history).headline), 'Yes, in what can be measured: common letter pairs are faster.');
});
