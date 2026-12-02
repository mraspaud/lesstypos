'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: statistical primitives used by the sequence model.
const FT = load();
const { near } = require('./helpers/assert');

test('regularized incomplete beta matches known values', () => {
  near(FT.stats.betaCdf(0.5, 1, 1), 0.5, 1e-9);
  near(FT.stats.betaCdf(0.2, 2, 3), 0.1808, 1e-4); // 1-(0.8^4+4*0.2*0.8^3)
  near(FT.stats.betaCdf(0.01, 1, 99), 1 - Math.pow(0.99, 99), 1e-9);
});

test('normal cdf matches known values', () => {
  near(FT.stats.normCdf(0), 0.5, 1e-7);
  near(FT.stats.normCdf(1.6448536), 0.95, 1e-6);
});

test('Van Selst & Jolicoeur non-recursive trimming removes a gross outlier only', () => {
  const v = [100, 110, 95, 105, 98, 102, 400];
  assert.deepEqual(plain(FT.stats.vjTrim(v)), [100, 110, 95, 105, 98, 102]);
  assert.deepEqual(plain(FT.stats.vjTrim([100, 300, 200])), [100, 300, 200]); // n < 4: untouched
});

test('recency weight follows the FSRS power-law curve shape', () => {
  near(FT.stats.recencyWeight(0, 3), 1, 1e-12);
  near(FT.stats.recencyWeight(3, 3), 0.9, 1e-9);
  assert.ok(FT.stats.recencyWeight(30, 3) < FT.stats.recencyWeight(10, 3));
});

// Functionality: how credible it is that one beta-distributed proportion is
// more than a multiple of another (used to compare two error rates). The
// expected values are Monte Carlo estimates (10^6 draws, standard error at
// most 0.0005) or exact for uniform distributions.
test('the probability that one beta proportion exceeds a multiple of another', () => {
  const above = FT.stats.betaRatioAbove;
  near(above(1, 1, 1, 1, 1), 0.5, 2e-3);
  near(above(1, 1, 1, 1, 2), 0.25, 2e-3); // area of the triangle x > 2y
  near(above(1, 1, 1, 1, 0.5), 0.75, 2e-3);
  near(above(175, 5627, 79, 4323, 2), 0.1033, 3e-3);
  near(above(175, 5627, 79, 4323, 3), 0, 1e-4);
  near(above(61, 2941, 11, 1741, 3), 0.6209, 3e-3);
  near(above(3, 1201, 2, 601, 2), 0.1811, 3e-3);
});

// References from a 20,000-point grid of the two densities.
test('the probability that one beta proportion exceeds another by at least d', () => {
  const above = FT.stats.betaDifferenceAbove;
  near(above(1, 1, 1, 1, 0), 0.5, 2e-3);
  near(above(1, 1, 1, 1, 0.5), 0.125, 2e-3); // area of the triangle x > y + 0.5
  near(above(990, 12, 980, 22, 0.005), 0.8076, 3e-3);
  near(above(197, 5, 195, 7, 0.005), 0.6145, 3e-3);
  near(above(50, 2, 48, 4, 0), 0.8186, 3e-3);
  near(above(9851, 151, 9701, 301, 0.005), 1, 1e-4);
});

test('the probability that one beta proportion exceeds a multiple of another, with no errors or all errors', () => {
  const above = FT.stats.betaRatioAbove;
  near(above(1, 1501, 1, 751, 2), 0.2008, 3e-3); // no errors in either
  near(above(1, 1501, 1, 751, 3), 0.1423, 3e-3);
  near(above(1501, 1, 11, 741, 3), 1, 1e-4); // all errors in the first
  near(above(11, 1491, 751, 1, 2), 0, 1e-4); // all errors in the second
});

// Functionality: posterior FDR set selection (Newton et al. 2004; Müller,
// Parmigiani & Rice 2006): the most probable discoveries, as many as keep the
// mean posterior probability of a false one at most q.
test('the posterior FDR set takes the most probable, as many as keep the mean false probability at most q', () => {
  const select = (ps, q) => plain(FT.stats.posteriorFdrSet(ps, q));
  assert.deepEqual(select([0.99, 0.6, 0.999, 0.97], 0.05), [true, false, true, true]);   // 0.031 with 0.97; 0.11 with 0.6
  assert.deepEqual(select([0.9], 0.05), [false]);
  assert.deepEqual(select([0.999, 0.999, 0.999, 0.86], 0.05), [true, true, true, true]); // 0.036: carried by the others
  assert.deepEqual(select([], 0.05), []);
});

test('equally probable hypotheses are selected together or not at all', () => {
  assert.deepEqual(plain(FT.stats.posteriorFdrSet([0.99, 0.9, 0.99, 0.9], 0.05)), [true, false, true, false]);   // 0.04 with one 0.9, 0.055 with both
});

test('the bar of a posterior FDR set is its smallest selected probability, above every probability when none is selected', () => {
  assert.equal(FT.stats.posteriorFdrCutoff([0.99, 0.6, 0.999, 0.97], 0.05), 0.97);
  assert.equal(FT.stats.posteriorFdrCutoff([0.9], 0.05), Infinity);
  assert.equal(FT.stats.posteriorFdrCutoff([], 0.05), Infinity);
});

// Functionality: the difference of two means with a percentile bootstrap
// interval (Efron & Tibshirani 1993), reproducible from its seed.
test('a bootstrap difference of means lies inside its interval, the same for the same seed', () => {
  const a = [5, 6, 7, 8, 9, 6, 8], b = [1, 2, 3, 2, 1, 3, 2];
  const d = plain(FT.stats.bootstrapDifference(a, b, FT.rng(3), 0.95));
  near(d.difference, 7 - 2, 1e-9);
  assert.ok(d.low < d.difference && d.difference < d.high, JSON.stringify(d));
  assert.deepEqual(plain(FT.stats.bootstrapDifference(a, b, FT.rng(3), 0.95)), d);
});

// Functionality: a percentile bootstrap interval of any statistic, over
// whole items drawn with replacement (Efron & Tibshirani 1993).
test('a bootstrap interval of a statistic holds its value on the sample, the same for the same seed', () => {
  const items = [3, 5, 4, 6, 8, 7, 5, 4];
  const interval = plain(FT.stats.bootstrapInterval(items, FT.stats.mean, FT.rng(7), 0.95));
  assert.ok(interval.low < FT.stats.mean(items) && FT.stats.mean(items) < interval.high, JSON.stringify(interval));
  assert.ok(interval.low >= 3 && interval.high <= 8);
  assert.deepEqual(plain(FT.stats.bootstrapInterval(items, FT.stats.mean, FT.rng(7), 0.95)), interval);
});

test('a bootstrap interval leaves out resamples without a statistic, and is null when none has one', () => {
  const evenOnly = (xs) => (xs.every((x) => x % 2 === 0) ? null : FT.stats.mean(xs));
  const interval = plain(FT.stats.bootstrapInterval([1, 2], evenOnly, FT.rng(1), 0.95));
  assert.ok(interval.low >= 1 && interval.high <= 1.5, JSON.stringify(interval));   // never the mean 2 of [2, 2]
  assert.equal(FT.stats.bootstrapInterval([2, 4], evenOnly, FT.rng(1), 0.95), null);
});

// Functionality: a robust trend, the Theil–Sen slope (Theil 1950; Sen 1968):
// the median of the slopes between every two points, so one odd point
// cannot tilt it.
test('the Theil–Sen slope is the median of the slopes between every two points', () => {
  assert.equal(FT.stats.theilSen([0, 1, 2, 3], [10, 12, 14, 16]), 2);
  assert.equal(FT.stats.theilSen([0, 1, 2, 3, 4], [10, 12, 14, 100, 18]), 2);   // one outlier
  assert.equal(FT.stats.theilSen([0, 1, 3], [0, 1, 3]), 1);                    // uneven gaps
});

test('the Theil–Sen slope skips points at the same x, and has none without two different x', () => {
  assert.equal(FT.stats.theilSen([0, 0, 2], [0, 4, 2]), 0);   // slopes 1 and −1, not the vertical pair
  assert.equal(FT.stats.theilSen([1, 1], [0, 5]), null);
  assert.equal(FT.stats.theilSen([1], [0]), null);
});

// Functionality: Student's t distribution and the Welch t-interval for a
// difference of two means (Welch 1947), honest at small samples.
test('the t distribution’s quantiles match the tables', () => {
  near(FT.stats.tQuantile(0.975, 1), 12.706205, 1e-4);
  near(FT.stats.tQuantile(0.975, 10), 2.228139, 1e-5);
  near(FT.stats.tQuantile(0.975, 30), 2.042272, 1e-5);
  near(FT.stats.tQuantile(0.95, 5), 2.015048, 1e-5);
  near(FT.stats.tQuantile(0.025, 10), -2.228139, 1e-5);
});

test('the Welch interval of equal spreads and sizes has the pooled degrees of freedom', () => {
  const d = plain(FT.stats.welchDifference([1, 2, 3, 4, 5], [3, 4, 5, 6, 7], 0.95));
  near(d.difference, -2, 1e-12);
  near(d.df, 8, 1e-9);
  near(d.low, -2 - 2.306004, 1e-5);
  near(d.high, -2 + 2.306004, 1e-5);
});

test('the Welch interval of unequal spreads takes the Welch–Satterthwaite degrees of freedom', () => {
  const d = plain(FT.stats.welchDifference([1, 2, 3, 4, 5], [2, 4, 6, 8, 10], 0.95));
  near(d.df, 100 / 17, 1e-9);                     // (0.5 + 2)^2 / (0.5^2 / 4 + 2^2 / 4)
  near(d.high - d.difference, FT.stats.tQuantile(0.975, 100 / 17) * Math.sqrt(2.5), 1e-9);
});

test('the probability that one mean exceeds another by more than d, under Welch’s t', () => {
  const above = (d) => FT.stats.welchAbove([1, 2, 3, 4, 5], [3, 4, 5, 6, 7], d);
  near(above(-2), 0.5, 1e-9);
  near(above(-2 - 2.306004), 0.975, 1e-5);
  near(above(0), FT.stats.tCdf(-2, 8), 1e-9);
  assert.equal(FT.stats.welchAbove([2, 2, 2], [1, 1, 1], 0.5), 1);
  assert.equal(FT.stats.welchAbove([2, 2, 2], [1, 1, 1], 1.5), 0);
});

test('two groups without spread give their difference as the whole interval', () => {
  assert.deepEqual(plain(FT.stats.welchDifference([2, 2, 2], [1, 1, 1], 0.95)), { difference: 1, low: 1, high: 1, df: null });
});
