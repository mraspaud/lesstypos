// Statistical primitives.
(function (FT) {
  'use strict';

  // Lanczos approximation of log-gamma.
  var LG = [676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7];
  function lgamma(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1;
    var a = 0.99999999999980993, t = x + 7.5;
    for (var i = 0; i < 8; i++) a += LG[i] / (x + i + 1);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }

  // Continued fraction for the incomplete beta (Lentz; Numerical Recipes betacf).
  function betacf(x, a, b) {
    var MAXIT = 300, EPS = 3e-14, FPMIN = 1e-300;
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= MAXIT; m++) {
      var m2 = 2 * m, aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      var del = d * c; h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }

  // Regularized incomplete beta I_x(a, b) = CDF of Beta(a, b) at x.
  // Design choice: when both parameters exceed NORMAL_BETA_ABOVE, the normal
  // approximation with the beta's mean and variance replaces the continued
  // fraction (its error there is far below the 0.95 decision threshold, and
  // the continued fraction converges slowly for large parameters).
  var NORMAL_BETA_ABOVE = 500;
  function betaCdf(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    if (a > NORMAL_BETA_ABOVE && b > NORMAL_BETA_ABOVE) {
      var mean = a / (a + b), v = a * b / ((a + b) * (a + b) * (a + b + 1));
      return normCdf((x - mean) / Math.sqrt(v));
    }
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    if (x < (a + 1) / (a + b + 2)) return bt * betacf(x, a, b) / a;
    return 1 - bt * betacf(1 - x, b, a) / b;
  }

  // erfc with fractional error < 1.2e-7 everywhere (Numerical Recipes erfcc,
  // Chebyshev fit).
  function erfc(x) {
    var z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    var r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
      t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  function erf(x) { return 1 - erfc(x); }
  function normCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }

  // Van Selst & Jolicoeur (1994) non-recursive procedure with moving criterion.
  // Criterion values by sample size: anchor points as used in CrumpLab's
  // implementation (1.458 at n=4 rising to 2.5 at n>=100). Design choice:
  // linear interpolation between the anchors. NOTE (open caveat): the anchors
  // are not re-verified against the original 1994 table.
  var VJ = [[4, 1.458], [5, 1.68], [6, 1.841], [7, 1.961], [8, 2.05], [9, 2.12],
    [10, 2.173], [11, 2.22], [12, 2.246], [13, 2.274], [14, 2.31], [15, 2.326],
    [20, 2.391], [25, 2.41], [30, 2.4305], [35, 2.45], [50, 2.48], [100, 2.5]];
  function vjCriterion(n) {
    if (n >= 100) return 2.5;
    for (var i = 1; i < VJ.length; i++) {
      if (n <= VJ[i][0]) {
        var a = VJ[i - 1], b = VJ[i];
        return a[1] + (b[1] - a[1]) * (n - a[0]) / (b[0] - a[0]);
      }
    }
    return 2.5;
  }
  function meanSd(v) {
    var m = 0; for (var i = 0; i < v.length; i++) m += v[i]; m /= v.length;
    var s = 0; for (i = 0; i < v.length; i++) s += (v[i] - m) * (v[i] - m);
    return [m, Math.sqrt(s / Math.max(v.length - 1, 1))];
  }
  // Design choice: one pass; the bounds come from the sample without its
  // largest value and apply to every value (low and high outliers alike).
  function vjTrim(values) {
    var n = values.length;
    if (n < 4) return values.slice();
    var maxI = 0;
    for (var i = 1; i < n; i++) if (values[i] > values[maxI]) maxI = i;
    var rest = values.filter(function (_, j) { return j !== maxI; });
    var ms = meanSd(rest), c = vjCriterion(n);
    var lo = ms[0] - c * ms[1], hi = ms[0] + c * ms[1];
    return values.filter(function (x) { return x >= lo && x <= hi; });
  }

  function median(a) {
    if (!a.length) return null;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  // Log of a duration in ms, floored at 1 microsecond (two keystrokes can share a timestamp).
  function logOf(ms) { return Math.log(Math.max(ms, 1e-3)); }
  function mean(a) {
    if (!a.length) return null;
    return a.reduce(function (s, x) { return s + x; }, 0) / a.length;
  }
  function meanLog(a) {
    if (!a.length) return null;
    return a.reduce(function (s, x) { return s + logOf(x); }, 0) / a.length;
  }

  // Evidence weight by age in days: the FSRS forgetting-curve shape
  // R(t,S) = (1 + f t / S)^-d with f = 19/81, d = 0.5 (FSRS-4.5), so R(S) = 0.9.
  // Using it as an evidence weight is a design choice.
  function recencyWeight(ageDays, S) {
    return Math.pow(1 + (19 / 81) * Math.max(ageDays, 0) / S, -0.5);
  }

  // A beta distribution's mean +- BETA_GRID_SDS standard deviations, within
  // [0, 1]: the mass outside is negligible (design choice of the grid).
  var BETA_GRID_SDS = 8, BETA_GRID_STEPS = 200;
  function betaSupport(a, b) {
    var n = a + b, mean = a / n, sd = Math.sqrt(a * b / (n * n * (n + 1)));
    return [Math.max(0, mean - BETA_GRID_SDS * sd), Math.min(1, mean + BETA_GRID_SDS * sd)];
  }
  // P(X > x) for X ~ Beta(a, b), with support [lo, hi] from betaSupport.
  function betaAbove(x, a, b, support) {
    if (x <= support[0]) return 1;
    if (x >= support[1]) return 0;
    return 1 - betaCdf(x, a, b);
  }
  // E[f(Y)] for Y ~ Beta(a, b): the midpoint rule over its support, weighted
  // by the density and normalised over the grid.
  function overBeta(a, b, f) {
    var support = betaSupport(a, b), lo = support[0], step = (support[1] - lo) / BETA_GRID_STEPS;
    var logNorm = lgamma(a + b) - lgamma(a) - lgamma(b), sum = 0, mass = 0;
    for (var i = 0; i < BETA_GRID_STEPS; i++) {
      var y = lo + (i + 0.5) * step, w = Math.exp(logNorm + (a - 1) * Math.log(y) + (b - 1) * Math.log(1 - y));
      sum += w * f(y); mass += w;
    }
    return sum / mass;
  }
  // P(X > g(Y)) for independent X ~ Beta(a1, b1) and Y ~ Beta(a2, b2).
  function betaAboveOf(a1, b1, a2, b2, g) {
    var support = betaSupport(a1, b1);
    return overBeta(a2, b2, function (y) { return betaAbove(g(y), a1, b1, support); });
  }
  // P(X > r Y).
  function betaRatioAbove(a1, b1, a2, b2, r) { return betaAboveOf(a1, b1, a2, b2, function (y) { return r * y; }); }
  // P(X > Y + d).
  function betaDifferenceAbove(a1, b1, a2, b2, d) { return betaAboveOf(a1, b1, a2, b2, function (y) { return y + d; }); }

  // Posterior FDR set selection (Newton et al. 2004; Müller, Parmigiani &
  // Rice 2006): of hypotheses with posterior probabilities p of being real,
  // select the most probable, as many as keep the posterior expected false
  // discovery rate, the mean of (1 - p) over the selection, at most q.
  // Equal probabilities are selected together or not at all. Returns whether
  // each is selected.
  function posteriorFdrSet(probabilities, q) {
    var cutoff = posteriorFdrCutoff(probabilities, q);
    return probabilities.map(function (p) { return p >= cutoff; });
  }
  // The smallest probability that set selects (Infinity when none).
  function posteriorFdrCutoff(probabilities, q) {
    var sorted = probabilities.slice().sort(function (a, b) { return b - a; }), falseSum = 0, cutoff = Infinity;
    for (var k = 0; k < sorted.length; k++) {
      falseSum += 1 - sorted[k];
      var tieEnds = k + 1 === sorted.length || sorted[k + 1] !== sorted[k];
      if (tieEnds && falseSum / (k + 1) <= q) cutoff = sorted[k];
    }
    return cutoff;
  }

  // The difference of two means with a percentile bootstrap interval at
  // `confidence` (Efron & Tibshirani 1993), each group resampled on its own.
  var RESAMPLES = 2000;
  function bootstrapDifference(a, b, rng, confidence) {
    var diffs = [];
    var resampledMean = function (xs) {
      var sum = 0;
      for (var i = 0; i < xs.length; i++) sum += xs[Math.floor(rng() * xs.length)];
      return sum / xs.length;
    };
    for (var r = 0; r < RESAMPLES; r++) diffs.push(resampledMean(a) - resampledMean(b));
    return Object.assign({ difference: mean(a) - mean(b) }, percentileInterval(diffs, confidence));
  }

  // A percentile bootstrap interval at `confidence` (Efron & Tibshirani
  // 1993) of statistic(items), the items drawn whole with replacement. A
  // resample whose statistic is null is left out; null when none has one.
  function bootstrapInterval(items, statistic, rng, confidence) {
    var values = [];
    for (var r = 0; r < RESAMPLES; r++) {
      var resample = [];
      for (var i = 0; i < items.length; i++) resample.push(items[Math.floor(rng() * items.length)]);
      var value = statistic(resample);
      if (value != null) values.push(value);
    }
    return values.length ? percentileInterval(values, confidence) : null;
  }
  // The central `confidence` share of the resampled values.
  function percentileInterval(values, confidence) {
    var sorted = values.slice().sort(function (x, y) { return x - y; }), tail = (1 - confidence) / 2;
    return { low: sorted[Math.floor(tail * sorted.length)], high: sorted[Math.ceil((1 - tail) * sorted.length) - 1] };
  }

  // The Theil–Sen slope (Theil 1950; Sen 1968): the median of the slopes
  // between every two points with different x; null without such a pair.
  function theilSen(xs, ys) {
    var sorted = pairwiseSlopes(xs, ys), n = sorted.length, m = n >> 1;
    if (!n) return null;
    return n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  }
  // The slopes between every two points with different x, in order.
  function pairwiseSlopes(xs, ys) {
    var slopes = new Float64Array(xs.length * (xs.length - 1) / 2), n = 0;
    for (var i = 0; i < xs.length; i++) {
      for (var j = i + 1; j < xs.length; j++) if (xs[j] !== xs[i]) slopes[n++] = (ys[j] - ys[i]) / (xs[j] - xs[i]);
    }
    return slopes.subarray(0, n).sort();
  }
  // Sen's (1968) interval for the Theil–Sen slope at `confidence`: the
  // pairwise slopes ranked (N − C) / 2 and (N + C) / 2 + 1, C the normal
  // quantile times the standard deviation of the Mann–Kendall S (the
  // procedure of Gilbert 1987, 16.5), each rank rounded outwards. Points in
  // time order, at different x. Null when a rank falls outside the slopes.
  function senInterval(xs, ys, confidence) {
    var slopes = pairwiseSlopes(xs, ys), n = slopes.length;
    var c = normQuantile((1 + confidence) / 2) * Math.sqrt(mannKendallVariance(ys));
    var lowRank = Math.floor((n - c) / 2), highRank = Math.ceil((n + c) / 2) + 1;
    return lowRank >= 1 && highRank <= n ? { low: slopes[lowRank - 1], high: slopes[highRank - 1] } : null;
  }

  // The Mann–Kendall trend test (Mann 1945; Kendall 1975) on values in time
  // order: S, and the probability of an S at least as high (pUp) or at least
  // as low (pDown) without a trend. Up to EXACT_ORDERINGS_UP_TO values the
  // p-values count every ordering of the values (a permutation test, Pitman
  // 1937; ties as they are); beyond, the normal approximation with the
  // tie-corrected variance of S and a continuity correction (Kendall 1975).
  // Design choice: 8 values, 40,320 orderings.
  var EXACT_ORDERINGS_UP_TO = 8;
  function mannKendall(ys) {
    var s = kendallS(ys);
    if (ys.length <= EXACT_ORDERINGS_UP_TO) return exactMannKendall(ys, s);
    var sd = Math.sqrt(mannKendallVariance(ys));
    if (!sd) return { s: s, pUp: 1, pDown: 1 };
    return { s: s, pUp: 1 - normCdf((s - 1) / sd), pDown: normCdf((s + 1) / sd) };
  }
  function kendallS(ys) {
    var s = 0;
    for (var i = 0; i < ys.length; i++) for (var j = i + 1; j < ys.length; j++) s += ys[j] > ys[i] ? 1 : ys[j] < ys[i] ? -1 : 0;
    return s;
  }
  // Var(S) without a trend, less each group of t equal values' share t(t − 1)(2t + 5).
  function mannKendallVariance(ys) {
    var n = ys.length, counts = {}, ties = 0;
    ys.forEach(function (y) { counts[y] = (counts[y] || 0) + 1; });
    Object.keys(counts).forEach(function (y) { var t = counts[y]; ties += t * (t - 1) * (2 * t + 5); });
    return (n * (n - 1) * (2 * n + 5) - ties) / 18;
  }
  // Every ordering of the values (Heap's algorithm), counted.
  function exactMannKendall(ys, s) {
    var a = ys.slice(), c = a.map(function () { return 0; }), up = 0, down = 0, total = 0;
    var count = function () { var t = kendallS(a); total++; if (t >= s) up++; if (t <= s) down++; };
    count();
    for (var i = 1; i < a.length;) {
      if (c[i] < i) {
        var k = i % 2 ? c[i] : 0, swap = a[k];
        a[k] = a[i]; a[i] = swap;
        count();
        c[i]++; i = 1;
      } else { c[i] = 0; i++; }
    }
    return { s: s, pUp: up / total, pDown: down / total };
  }

  // Holm's (1979) step-down correction: whether each of several tests holds
  // at family-wise level alpha, the k-th smallest p-value of m against alpha / (m − k + 1).
  function holm(ps, alpha) {
    var order = ps.map(function (p, i) { return i; }).sort(function (a, b) { return ps[a] - ps[b]; });
    var holds = ps.map(function () { return false; });
    for (var k = 0; k < order.length && ps[order[k]] <= alpha / (order.length - k); k++) holds[order[k]] = true;
    return holds;
  }

  // The standard normal quantile, by bisection on normCdf.
  function normQuantile(p) {
    var lo = -10, hi = 10;
    for (var i = 0; i < 100; i++) { var mid = (lo + hi) / 2; if (normCdf(mid) < p) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  // Student's t distribution: P(T <= t) through the regularized incomplete
  // beta, P(|T| > t) = I_{df / (df + t^2)}(df / 2, 1 / 2) (Abramowitz &
  // Stegun 1964, 26.7.1), and its quantile by bisection.
  function tCdf(t, df) {
    var tail = 0.5 * betaCdf(df / (df + t * t), df / 2, 0.5);
    return t >= 0 ? 1 - tail : tail;
  }
  var T_BISECTIONS = 100;
  function tQuantile(p, df) {
    if (p < 0.5) return -tQuantile(1 - p, df);
    var lo = 0, hi = 1;
    while (tCdf(hi, df) < p) hi *= 2;
    for (var i = 0; i < T_BISECTIONS; i++) {
      var mid = (lo + hi) / 2;
      if (tCdf(mid, df) < p) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // Welch's comparison of two means (Welch 1947): the difference, its
  // standard error from each group's own variance, and the
  // Welch–Satterthwaite degrees of freedom (null without spread). Each group
  // needs 2 values.
  function welch(a, b) {
    var ma = meanSd(a), mb = meanSd(b), difference = ma[0] - mb[0];
    var va = ma[1] * ma[1] / a.length, vb = mb[1] * mb[1] / b.length, se2 = va + vb;
    if (!(se2 > 0)) return { difference: difference, se: 0, df: null };
    return { difference: difference, se: Math.sqrt(se2), df: se2 * se2 / (va * va / (a.length - 1) + vb * vb / (b.length - 1)) };
  }
  // The difference with a Welch t-interval at `confidence`.
  function welchDifference(a, b, confidence) {
    var w = welch(a, b);
    if (!w.se) return { difference: w.difference, low: w.difference, high: w.difference, df: null };
    var half = tQuantile((1 + confidence) / 2, w.df) * w.se;
    return { difference: w.difference, low: w.difference - half, high: w.difference + half, df: w.df };
  }
  // The probability that mean(a) - mean(b) exceeds d, reading Welch's t
  // distribution of the difference as its uncertainty (design choice: the
  // approximate posterior of the difference under flat priors).
  function welchAbove(a, b, d) {
    var w = welch(a, b);
    if (!w.se) return w.difference > d ? 1 : 0;
    return tCdf((w.difference - d) / w.se, w.df);
  }

  FT.stats = { bootstrapDifference: bootstrapDifference, theilSen: theilSen, senInterval: senInterval, mannKendall: mannKendall, EXACT_ORDERINGS_UP_TO: EXACT_ORDERINGS_UP_TO, holm: holm, bootstrapInterval: bootstrapInterval, welchDifference: welchDifference, welchAbove: welchAbove, tCdf: tCdf, tQuantile: tQuantile, lgamma: lgamma, betaCdf: betaCdf, betaRatioAbove: betaRatioAbove, betaDifferenceAbove: betaDifferenceAbove, normCdf: normCdf, vjTrim: vjTrim,
    vjCriterion: vjCriterion, recencyWeight: recencyWeight, meanSd: meanSd, median: median, mean: mean, meanLog: meanLog, logOf: logOf,
    posteriorFdrSet: posteriorFdrSet, posteriorFdrCutoff: posteriorFdrCutoff };
})(globalThis.FT);
