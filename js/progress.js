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
  // A benchmark set begun and not finished: { set, trial (the next one),
  // day (local day number of its last trial) }, kept so leaving between
  // trials does not lose it. Design choice: it resumes on that day only; a set
  // from an earlier day is dropped, as an incomplete set counts for nothing anyway.
  function cleanBenchmarkRun(run) {
    if (!run || typeof run !== 'object' || typeof run.set !== 'string' || !run.set) return null;
    var trial = Number(run.trial), day = run.day == null ? NaN : Number(run.day);
    if (!Number.isInteger(trial) || trial < 1 || trial > SET_SIZE || !Number.isInteger(day)) return null;
    return { set: run.set, trial: trial, day: day };
  }
  function resumeBenchmark(run, day) { return run && run.day === day ? run : null; }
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

  // "Am I improving?": each measure's daily values over a window that ends
  // today, its change per week (the Theil–Sen slope, Theil 1950; Sen 1968)
  // and a verdict from the Mann–Kendall trend test (Mann 1945; Kendall
  // 1975), which ranks the days and so copes with tied ratings.
  // Design choices: a verdict needs TREND_MIN_DAYS days; it is improving or
  // worse at TAIL or less in that direction (two-sided 5%), otherwise no
  // clear change. The window is WINDOW_DAYS calendar days up to today (3
  // weeks), BENCHMARK_WINDOW_DAYS for the weekly benchmark (8 weeks).
  var TREND_MIN_DAYS = 5, TAIL = 0.025, WINDOW_DAYS = 21, BENCHMARK_WINDOW_DAYS = 56, WEEK = 7;
  function trend(name, better, allDays, today, windowDays) {
    var days = allDays.filter(function (p) { return p.dayNumber > today - windowDays; });
    var entry = Object.assign({ measure: name, better: better, windowDays: windowDays, perWeek: null, verdict: 'not-enough' }, span(days));
    if (days.length < TREND_MIN_DAYS) return entry;
    var test = FT.stats.mannKendall(days.map(function (p) { return p.value; }));
    entry.perWeek = WEEK * FT.stats.theilSen(dayNumbers(days), days.map(function (p) { return p.value; }));
    entry.pUp = test.pUp; entry.pDown = test.pDown;
    var pBetter = better === 'lower' ? test.pDown : test.pUp, pWorse = better === 'lower' ? test.pUp : test.pDown;
    entry.verdict = pBetter <= TAIL ? 'improving' : pWorse <= TAIL ? 'worse' : 'no-clear-change';
    return entry;
  }
  function span(days) {
    var first = days[0], last = days[days.length - 1];
    return { days: days, since: first ? first.day : null, from: first ? first.value : null, to: last ? last.value : null };
  }
  function dayNumbers(days) { return days.map(function (p) { return p.dayNumber; }); }
  // The days of a series (byDay) with a value at key.
  function dailyValues(points, key) {
    return points.filter(function (p) { return p[key] != null; }).map(function (p) { return { day: p.day, dayNumber: FT.days.number(p.startedAt), value: p[key] }; });
  }

  function fixedByHand(h) { return !!h.vocabularyDecision && h.vocabularyDecision.action === 'manual'; }
  // Relaxed effort (the mean rating) and speed (the median WPM) of each day,
  // from the same rated, comparable relaxed practice, never while the
  // vocabulary was fixed by hand.
  function ratedRelaxedByDay(history) {
    var rated = history.filter(function (h) { return FT.history.isComparableRelaxed(h) && h.effort != null && !fixedByHand(h); });
    return byDay(rated, function (l) { return { effort: FT.stats.mean(l.map(function (h) { return h.effort; })), wpm: med(l, 'wpm') }; });
  }
  // Speed is the same when its Sen interval (FT.stats.senInterval) at
  // SAME_SPEED_CONFIDENCE lies within SAME_SPEED_WPM a week either way: two
  // one-sided tests at 5% (Schuirmann 1987). Design choice: 2 WPM a week.
  var SAME_SPEED_WPM = 2, SAME_SPEED_CONFIDENCE = 0.9;
  function sameSpeed(speed) {
    if (speed.verdict === 'not-enough') return false;
    var interval = FT.stats.senInterval(dayNumbers(speed.days), speed.days.map(function (p) { return p.value; }), SAME_SPEED_CONFIDENCE);
    return !!interval && WEEK * interval.low >= -SAME_SPEED_WPM && WEEK * interval.high <= SAME_SPEED_WPM;
  }

  // The vocabulary in use is the state of a staircase (FT.difficulty), not a
  // measurement, so it is described, not tested: where each day of relaxed
  // practice left it, and its steps up and down, since it was last set by
  // hand (fixed, or released where it was fixed).
  function vocabularyTrend(history, today) {
    var inWindow = sinceSetByHand(history).filter(function (h) { return FT.days.number(h.startedAt) > today - WINDOW_DAYS; });
    var days = dailyValues(byDay(inWindow, function (l) { return { frontier: l[l.length - 1].frontier }; }), 'frontier');
    var after = days.length ? inWindow.filter(function (h) { return FT.days.number(h.startedAt) > days[0].dayNumber; }) : [];
    var steps = function (action) { return after.filter(function (h) { return h.vocabularyDecision && h.vocabularyDecision.action === action; }).length; };
    return Object.assign({ measure: 'vocabulary', windowDays: WINDOW_DAYS, up: steps('advance'), down: steps('retreat') }, span(days));
  }
  // The relaxed exercises since the vocabulary was last set by hand: an
  // exercise with it fixed, or one that starts elsewhere than the last one left it.
  function sinceSetByHand(history) {
    var since = [], before = null;
    history.forEach(function (h) {
      if (h.type !== 'relaxed' || h.frontier == null) return;
      var decision = h.vocabularyDecision || {}, start = decision.from != null ? decision.from : h.frontier;
      if (fixedByHand(h) || (before != null && start !== before)) since = [];
      if (!fixedByHand(h)) since.push(h);
      before = h.frontier;
    });
    return since;
  }

  // The headline as a structure (FT.fmt words it). level: 'together' when
  // Holm's correction (Holm 1979) over the tested measures at FAMILY_ALPHA
  // keeps a change, 'alone' when a measure shows one only on its own,
  // 'none', or 'not-enough' without a tested measure; improving and worse:
  // the measures with that change at that level. Lower speed while the
  // vocabulary grows is said beside the vocabulary, not as worse.
  var FAMILY_ALPHA = 0.05;
  function headlineOf(m, benchmarkTaken) {
    var tested = [m.commonPairMs, m.effort, m.effort.speed, m.benchmark].filter(function (t) { return t.verdict !== 'not-enough'; });
    var holds = FT.stats.holm(tested.map(function (t) { return Math.min(1, 2 * Math.min(t.pUp, t.pDown)); }), FAMILY_ALPHA);
    var changed = function (keep) {
      return tested.filter(function (t, i) { return t.verdict !== 'no-clear-change' && keep(i); });
    };
    var together = changed(function (i) { return holds[i]; }), alone = changed(function () { return true; });
    var shown = together.length ? together : alone, speed = m.effort.speed;
    var vocabulary = m.vocabulary.to > m.vocabulary.from && !m.vocabulary.down ? 'grew' : m.vocabulary.to < m.vocabulary.from && !m.vocabulary.up ? 'shrank' : null;
    var names = function (verdict) {
      return shown.filter(function (t) { return t.verdict === verdict && !(t === speed && verdict === 'worse' && vocabulary === 'grew'); }).map(function (t) { return t.measure; });
    };
    var improving = names('improving'), effortAtSameSpeed = improving.indexOf('effort') >= 0 && speed.sameSpeed;
    var speedLower = vocabulary === 'grew' && shown.indexOf(speed) >= 0 && speed.verdict === 'worse';
    return { level: together.length ? 'together' : alone.length ? 'alone' : tested.length ? 'none' : 'not-enough',
      improving: improving, worse: names('worse'), effortAtSameSpeed: effortAtSameSpeed, vocabulary: vocabulary,
      speedAsVocabularyGrows: speedLower ? 'lower' : vocabulary === 'grew' && speed.sameSpeed && !effortAtSameSpeed ? 'same' : null,
      benchmarkTaken: benchmarkTaken };
  }

  // Am I improving? as of `now`: one entry per measure (common-pair time,
  // relaxed effort with relaxed speed beside it as speed, the vocabulary in
  // use, the benchmark: the median of each day's complete sets), and the
  // headline over them.
  function improving(history, now) {
    var s = series(history), today = FT.days.number(now), rated = ratedRelaxedByDay(history);
    var m = {
      commonPairMs: trend('commonPairMs', 'lower', dailyValues(s.commonPairMs, 'commonPairMs'), today, WINDOW_DAYS),
      effort: trend('effort', 'lower', dailyValues(rated, 'effort'), today, WINDOW_DAYS),
      vocabulary: vocabularyTrend(history, today),
      benchmark: trend('benchmark', 'higher', dailyValues(byDay(s.benchmark, function (sets) { return { wpm: med(sets, 'wpm') }; }), 'wpm'), today, BENCHMARK_WINDOW_DAYS),
    };
    m.effort.speed = trend('speed', 'higher', dailyValues(rated, 'wpm'), today, WINDOW_DAYS);
    m.effort.speed.sameSpeed = sameSpeed(m.effort.speed);
    return { measures: [m.commonPairMs, m.effort, m.vocabulary, m.benchmark], headline: headlineOf(m, s.benchmark.length > 0) };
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

  FT.progress = { improving: improving, TREND_MIN_DAYS: TREND_MIN_DAYS, TAIL: TAIL, FAMILY_ALPHA: FAMILY_ALPHA, WINDOW_DAYS: WINDOW_DAYS, BENCHMARK_WINDOW_DAYS: BENCHMARK_WINDOW_DAYS, SAME_SPEED_WPM: SAME_SPEED_WPM, SAME_SPEED_CONFIDENCE: SAME_SPEED_CONFIDENCE, completeSets: completeSets, previousSet: previousSet, benchmarkStatus: benchmarkStatus, cleanBenchmarkRun: cleanBenchmarkRun, resumeBenchmark: resumeBenchmark, sumKeys: sumKeys, compare: compare, benchmarkResult: benchmarkResult, series: series,
    fluencyCheck: fluencyCheck, FLUENCY_MIN_COVERAGE: FLUENCY_MIN_COVERAGE };
})(globalThis.FT);
