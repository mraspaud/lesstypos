// Progress at matched effort and accuracy (design principle: lower effort at
// the same speed is progress, as is more speed at the same effort).
(function (FT) {
  'use strict';
  var N = 5, MIN = 2, ACC_TOL = 0.01;

  function comparable(h, cur) {
    var acc = h.firstAttemptAccuracy, curAcc = cur.firstAttemptAccuracy;
    return h.type === cur.type && h.effort != null && FT.history.isComparable(h) &&
      (curAcc == null || acc == null || acc >= curAcc - ACC_TOL);
  }

  function compare(history, cur) {
    if (!cur || cur.effort == null || !FT.history.isComparable(cur)) return null;
    var pool = history.filter(function (h) { return h !== cur && comparable(h, cur); });
    var same = pool.filter(function (h) { return h.effort === cur.effort; }).slice(-N);
    var higher = pool.filter(function (h) { return h.effort > cur.effort; }).slice(-N);
    var med = function (a) { return FT.stats.median(a.map(function (h) { return h.wpm; })); };
    if (higher.length >= MIN) {
      var hb = med(higher);
      if (cur.wpm >= hb - 1) {
        return { kind: 'lower-effort', effort: cur.effort, baselineWpm: hb, deltaWpm: cur.wpm - hb };
      }
    }
    if (same.length >= MIN) {
      var b = med(same), d = cur.wpm - b;
      return { kind: 'same-effort', effort: cur.effort, baselineWpm: b, deltaWpm: d };
    }
    return null;
  }

  // A benchmark trial counts only if it ran (nearly) its full length.
  var FULL_TRIAL = 0.9, SET_SIZE = 3, DUE_DAYS = 7;
  function fullTrial(h) { return h.wpm != null && (!h.plannedMs || h.durationMs >= FULL_TRIAL * h.plannedMs); }

  // A benchmark set (usually 3 trials) is scored by the median of its full trials.
  function benchmarkResult(history, set) {
    var trials = history.filter(function (h) { return h.type === 'benchmark' && h.benchmarkSet === set && fullTrial(h); });
    if (!trials.length) return null;
    var wpm = trials.map(function (h) { return h.wpm; });
    return { set: set, trials: trials.length, wpm: FT.stats.median(wpm),
      firstAttemptAccuracy: FT.stats.median(trials.map(function (h) { return h.firstAttemptAccuracy; })),
      min: Math.min.apply(null, wpm), max: Math.max.apply(null, wpm),
      startedAt: Math.min.apply(null, trials.map(function (h) { return h.startedAt; })) };
  }

  // Groups entries by local day and summarises each day with fn(entries).
  function byDay(entries, fn) {
    var days = [], groups = {};
    entries.forEach(function (h) {
      var k = FT.days.key(h.startedAt);
      if (!groups[k]) { groups[k] = []; days.push(k); }
      groups[k].push(h);
    });
    return days.sort().map(function (k) { return Object.assign({ day: k, startedAt: groups[k][0].startedAt }, fn(groups[k])); });
  }
  // Median of [value, weight] pairs.
  function weightedMedian(pairs) {
    var s = pairs.slice().sort(function (a, b) { return a[0] - b[0]; });
    var total = s.reduce(function (a, p) { return a + p[1]; }, 0), acc = 0;
    for (var i = 0; i < s.length; i++) { acc += s[i][1]; if (acc >= total / 2) return s[i][0]; }
    return null;
  }
  function med(list, key) {
    var v = list.map(function (h) { return h[key]; }).filter(function (x) { return x != null; });
    return v.length ? FT.stats.median(v) : null;
  }


  // Complete benchmark sets (3 full trials), oldest first.
  function completeSets(history) {
    var sets = [];
    history.forEach(function (h) { if (h.type === 'benchmark' && h.benchmarkSet && sets.indexOf(h.benchmarkSet) < 0) sets.push(h.benchmarkSet); });
    return sets.map(function (set) { return benchmarkResult(history, set); })
      .filter(function (r) { return r && r.trials >= SET_SIZE; });
  }
  function previousSet(history, set) {
    var all = completeSets(history), i = all.map(function (r) { return r.set; }).indexOf(set);
    var before = i < 0 ? all : all.slice(0, i);
    return before.length ? before[before.length - 1] : null;
  }
  // Is a benchmark due? Based on the last complete set, in calendar days.
  function benchmarkStatus(history, now) {
    var all = completeSets(history), last = all.length ? all[all.length - 1] : null;
    var days = last ? FT.days.between(last.startedAt, now) : null;
    return { last: last, days: days, due: !last || days >= DUE_DAYS };
  }
  // The experimental fluency index (FT.fluency) is shown only where at least
  // FLUENCY_MIN_COVERAGE of the reference was timed from contexts of two
  // characters or more (design choice: half).
  var FLUENCY_MIN_COVERAGE = 0.5;
  function fluencyShown(h) { return h.fluencyWpm != null && h.fluencyCoverage >= FLUENCY_MIN_COVERAGE; }
  var orNull = function (x) { return x == null ? null : x; };
  // The index after the last exercise of each day; keysChanged: typed with
  // other multi-letter keys than the day before, which moves the index
  // without any change in typing.
  function fluencyByDay(history) {
    var keysOf = function (h) { return (h.fluencyKeys || []).slice().sort().join(' '); }, before = null;
    return byDay(history.filter(fluencyShown), function (l) {
      var last = l[l.length - 1], keys = keysOf(last), changed = before !== null && keys !== before;
      before = keys;
      return { wpm: last.fluencyWpm, effortlessWpm: orNull(last.effortlessWpm), coverage: last.fluencyCoverage, keysChanged: changed };
    });
  }
  // Each complete benchmark set against the index predicted before its first
  // trial: rows, and per variant the mean absolute error and the mean error
  // (positive: over-predicting), or null without a checked set.
  function fluencyCheck(history) {
    var rows = completeSets(history).map(function (r) {
      var first = history.filter(function (h) { return h.type === 'benchmark' && h.benchmarkSet === r.set; })[0];
      return fluencyShown(first) ? { set: r.set, startedAt: r.startedAt, measured: r.wpm, fluencyWpm: first.fluencyWpm,
        effortlessWpm: orNull(first.effortlessWpm), coverage: first.fluencyCoverage } : null;
    }).filter(Boolean);
    function errors(key) {
      var e = rows.filter(function (r) { return r[key] != null; }).map(function (r) { return r[key] - r.measured; });
      return e.length ? { sets: e.length, meanAbsoluteError: FT.stats.mean(e.map(Math.abs)), meanError: FT.stats.mean(e) } : null;
    }
    return { rows: rows, fluency: errors('fluencyWpm'), effortless: errors('effortlessWpm') };
  }

  // Comparable progress series (comparable sessions only, one point per day):
  //   relaxed       comparable relaxed practice (FT.history.isComparableRelaxed): WPM, accuracy, effort, rhythm, word-start penalty;
  //   benchmark     complete sets of 3 trials (median and range);
  //   commonPairMs  common-pair timing from relaxed practice (one exercise
  //                 type, so comparable), weighted by the number of intervals behind each.
  //   fluency       the experimental fluency index, A and B, with its coverage.
  function series(history) {
    var relaxed = history.filter(FT.history.isComparableRelaxed);
    var effort = function (l) { return FT.stats.mean(l.map(function (h) { return h.effort; }).filter(function (x) { return x != null; })); };
    return {
      relaxed: byDay(relaxed, function (l) {
        return { exercises: l.length, wpm: med(l, 'wpm'), firstAttemptAccuracy: med(l, 'firstAttemptAccuracy'), effort: effort(l),
          rhythmCv: med(l, 'rhythmCv'), wordStartMs: med(l, 'wordStartMs') };
      }),
      benchmark: completeSets(history),
      commonPairMs: byDay(history.filter(function (h) { return h.type === 'relaxed' && h.commonPairMs != null; }), function (l) {
        return { commonPairMs: weightedMedian(l.map(function (h) { return [h.commonPairMs, h.commonPairIntervals || 1]; })) };
      }),
      fluency: fluencyByDay(history),
    };
  }

  // "Am I improving?": a trend per measure over its daily values. The change
  // per week is the Theil–Sen slope over local days (FT.stats.theilSen), its
  // interval a percentile bootstrap over days (FT.stats.bootstrapInterval),
  // seeded so the page shows the same interval each time. It reads the
  // latest TREND_DAYS days with a value (design choice: 21, three weeks of
  // daily practice), so it says how things go lately, and the bootstrap
  // stays quick.
  var TREND_MIN_DAYS = 5, TREND_DAYS = 21, TREND_CONFIDENCE = 0.95, WEEK = 7;
  function trend(name, better, allDays) {
    var days = allDays.slice(-TREND_DAYS), first = days[0], last = days[days.length - 1];
    var entry = { measure: name, better: better, days: days, trend: null, verdict: 'not-enough', from: first ? first.value : null, to: last ? last.value : null };
    if (days.length < TREND_MIN_DAYS) return entry;
    var interval = FT.stats.bootstrapInterval(days, changePerWeek, FT.rng(seedOf(name) + days.length), TREND_CONFIDENCE);
    entry.trend = { perWeek: changePerWeek(days), low: interval.low, high: interval.high };
    entry.verdict = verdict(entry.trend, better);
    return entry;
  }
  function changePerWeek(days) {
    var slope = FT.stats.theilSen(days.map(function (p) { return p.dayNumber; }), days.map(function (p) { return p.value; }));
    return slope == null ? null : slope * WEEK;
  }
  // Design choice: improving only when the whole interval lies on the good
  // side, worse only when it lies on the bad side, otherwise steady (a verdict
  // needs TREND_MIN_DAYS days).
  function verdict(t, better) {
    var good = better === 'lower' ? -1 : 1, low = good * t.low, high = good * t.high;
    return low > 0 && high > 0 ? 'improving' : low < 0 && high < 0 ? 'worse' : 'steady';
  }
  function seedOf(name) {
    var seed = 0;
    for (var i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) >>> 0;
    return seed;
  }
  // The days of a series (byDay) with a value at key.
  function dailyValues(points, key) {
    return points.filter(function (p) { return p[key] != null; }).map(function (p) { return { day: p.day, dayNumber: FT.days.number(p.startedAt), value: p[key] }; });
  }
  // The vocabulary in use as relaxed practice left it each day (only relaxed
  // practice moves it: product decision), unless it was fixed by hand.
  function vocabularyByDay(history) {
    var chosenByTrainer = function (h) { return h.type === 'relaxed' && h.frontier != null && !(h.vocabularyDecision && h.vocabularyDecision.action === 'manual'); };
    return byDay(history.filter(chosenByTrainer), function (l) { return { frontier: l[l.length - 1].frontier }; });
  }
  // One entry per measure that does not move with the vocabulary level:
  // common-pair time, relaxed effort (relaxed speed beside it as speed), the
  // vocabulary in use, and the benchmark (the median of each day's complete sets).
  function improving(history) {
    var s = series(history);
    var effort = trend('effort', 'lower', dailyValues(s.relaxed, 'effort'));
    effort.speed = trend('speed', 'higher', dailyValues(s.relaxed, 'wpm'));
    var benchmarkDays = byDay(s.benchmark, function (sets) { return { wpm: med(sets, 'wpm') }; });
    return [
      trend('commonPairMs', 'lower', dailyValues(s.commonPairMs, 'commonPairMs')),
      effort,
      trend('vocabulary', 'higher', dailyValues(vocabularyByDay(history), 'frontier')),
      trend('benchmark', 'higher', dailyValues(benchmarkDays, 'wpm')),
    ];
  }

  // Adds up per-key statistics across history entries.
  function sumKeys(entries) {
    var keys = {}, land = {};
    entries.forEach(function (h) {
      var presses = h.keyPresses || {}, landings = h.wrongPressLandings || {};
      Object.keys(presses).forEach(function (k) {
        var a = keys[k] || (keys[k] = [0, 0]);
        a[0] += presses[k][0]; a[1] += presses[k][1];
      });
      Object.keys(landings).forEach(function (c) { land[c] = (land[c] || 0) + landings[c]; });
    });
    return { keys: keys, land: land };
  }

  FT.progress = { improving: improving, TREND_DAYS: TREND_DAYS, TREND_MIN_DAYS: TREND_MIN_DAYS, TREND_CONFIDENCE: TREND_CONFIDENCE, completeSets: completeSets, previousSet: previousSet, benchmarkStatus: benchmarkStatus, sumKeys: sumKeys, compare: compare, benchmarkResult: benchmarkResult, series: series,
    fluencyCheck: fluencyCheck, FLUENCY_MIN_COVERAGE: FLUENCY_MIN_COVERAGE };
})(globalThis.FT);
