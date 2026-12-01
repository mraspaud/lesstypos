// Suggestions for the daily training (user decision: the programme explains
// and suggests; nothing changes until the typist accepts). Each rule reads
// the typist's own evidence and, when it applies, proposes one change with
// its numbers and one sentence (FT.fmt.suggestion). The rules and their
// thresholds are design choices.
// A dismissed suggestion stays hidden until its evidence has a later day.
(function (FT) {
  'use strict';
  var P = FT.programme;

  // Design choices: the last RECENT exercises of each kind, at least
  // AT_LEAST of them.
  var RECENT = 5, AT_LEAST = 3;

  function dayOf(h) { return FT.days.number(h.startedAt); }
  function lastDay(entries) { return entries.reduce(function (a, h) { return Math.max(a, dayOf(h)); }, -Infinity); }
  function stepOf(def, type) { return def.steps.filter(function (s) { return s.type === type; })[0]; }
  // The settings change of a programme edited by edit, on a copy.
  function changed(def, edit) {
    var copy = P.copy(def);
    edit(copy);
    return { programme: copy };
  }
  function enabledStep(def, type) { var step = stepOf(def, type); return step && step.enabled ? step : null; }
  function recent(history, types) {
    return history.filter(function (h) { return types.indexOf(h.type) >= 0 && FT.history.isComparable(h); }).slice(-RECENT);
  }
  var median = function (entries, field) { return FT.stats.median(entries.map(function (h) { return h[field]; })); };

  // Bursts 2 days a week: speed bursts well above relaxed speed, at the
  // accuracy a burst round needs to count as met (FT.bursts.MIN_ACC), have
  // done their part, and the time can go to fewer days. Practice spread over
  // days is learnt better per hour (Baddeley & Longman 1978, typing); the
  // days and the 1.15× bar are design choices.
  var BURSTS = { above: 1.15, accuracy: FT.bursts.MIN_ACC, days: [1, 4] };
  var burstsTwiceWeekly = {
    rule: 'bursts-twice-weekly', scope: 'programme',
    find: function (o) {
      var step = enabledStep(o.def, 'bursts'), history = o.history;
      if (!step || step.days) return null;
      var bursts = recent(history, ['bursts']), relaxed = recent(history, ['relaxed']);
      if (bursts.length < AT_LEAST || relaxed.length < AT_LEAST) return null;
      var burstWpm = median(bursts, 'wpm'), relaxedWpm = median(relaxed, 'wpm'), burstAccuracy = median(bursts, 'firstAttemptAccuracy');
      if (burstWpm / relaxedWpm < BURSTS.above || burstAccuracy < BURSTS.accuracy) return null;
      return { day: lastDay(bursts.concat(relaxed)), evidence: { bursts: bursts.length, relaxed: relaxed.length, burstWpm: burstWpm, relaxedWpm: relaxedWpm,
        ratio: burstWpm / relaxedWpm, burstAccuracy: burstAccuracy, minutes: step.minutes } };
    },
    accept: function (o) { return changed(o.def, function (def) { stepOf(def, 'bursts').days = BURSTS.days.slice(); }); },
  };

  // More targeted time: slip pairs or sequences with more errors in
  // training (errors before slowness, FT.stages) get targeted practice of
  // TARGETED.minutes, taken from relaxed practice down to TARGETED.relaxedFloor
  // minutes at most (design choices).
  var TARGETED = { minutes: 5, relaxedFloor: 3 };
  function fromRelaxed(def, extra) {
    var relaxed = enabledStep(def, 'relaxed');
    return relaxed ? Math.max(0, Math.min(extra, relaxed.minutes - TARGETED.relaxedFloor)) : 0;
  }
  var moreTargeted = {
    rule: 'more-targeted', scope: 'programme',
    find: function (o) {
      var step = enabledStep(o.def, 'targeted'), history = o.history;
      var pairs = o.state.contrastPairs.length, sequences = o.state.targets.filter(FT.focus.withErrors).length;
      if (!history.length || !step || step.minutes >= TARGETED.minutes || !(pairs || sequences)) return null;
      return { day: lastDay(history), evidence: { pairs: pairs, sequences: sequences, minutes: step.minutes, toMinutes: TARGETED.minutes,
        fromRelaxed: fromRelaxed(o.def, TARGETED.minutes - step.minutes) } };
    },
    accept: function (o, found) {
      return changed(o.def, function (def) {
        var step = stepOf(def, 'targeted');
        if (found.evidence.fromRelaxed) stepOf(def, 'relaxed').minutes -= found.evidence.fromRelaxed;
        step.minutes = Math.max(step.minutes, TARGETED.minutes);
      });
    },
  };

  // More prose: prose credibly less accurate (first try, per key press) than
  // the word exercises (relaxed practice and the warm-up), by at least
  // PROSE.gap, P > PROSE.probability under beta posteriors with a uniform
  // prior (as the vocabulary's decision, FT.difficulty), gets PROSE.extra
  // more minutes (design choices: the gap, the probability, the minutes).
  var PROSE = { gap: 0.005, probability: 0.9, extra: 2 };
  // Key presses and first-try errors of exercises (FT.progress.sumKeys of their keyPresses).
  function pressCounts(entries) {
    var keys = FT.progress.sumKeys(entries).keys, n = 0, errors = 0;
    Object.keys(keys).forEach(function (k) { n += keys[k][0]; errors += keys[k][1]; });
    return { n: n, errors: errors, accuracy: n ? 1 - errors / n : null };
  }
  var moreProse = {
    rule: 'more-prose', scope: 'programme',
    find: function (o) {
      var step = enabledStep(o.def, 'prose'), history = o.history;
      if (!step || step.minutes + PROSE.extra > P.MAX_MINUTES) return null;
      var prose = recent(history, ['prose']), words = recent(history, ['relaxed', 'warmup']);
      if (prose.length < AT_LEAST || words.length < AT_LEAST) return null;
      var p = pressCounts(prose), w = pressCounts(words);
      if (!p.n || !w.n) return null;
      var probability = FT.stats.betaDifferenceAbove(1 + w.n - w.errors, 1 + w.errors, 1 + p.n - p.errors, 1 + p.errors, PROSE.gap);
      if (!(probability > PROSE.probability)) return null;
      return { day: lastDay(prose.concat(words)), evidence: { prose: prose.length, words: words.length, proseAccuracy: p.accuracy, wordAccuracy: w.accuracy,
        probability: probability, minutes: step.minutes, toMinutes: step.minutes + PROSE.extra } };
    },
    accept: function (o) {
      return changed(o.def, function (def) { var step = stepOf(def, 'prose'); step.minutes = Math.min(P.MAX_MINUTES, step.minutes + PROSE.extra); });
    },
  };

  // A lighter day: after a training whose rated exercises took effort
  // LIGHTER.effort or more on average (4, demanding: constant
  // concentration), today's run leaves out the most demanding steps, speed
  // bursts and targeted practice (design choices); the saved programme stays.
  var LIGHTER = { effort: 4, leftOut: ['bursts', 'targeted'] };
  function leftOutOnALighterDay(step) { return LIGHTER.leftOut.indexOf(step.type) >= 0; }
  function lighter(def) {
    var light = P.copy(def);
    light.steps.filter(leftOutOnALighterDay).forEach(function (s) { s.enabled = false; });
    return light;
  }
  // The exercises of the last daily training.
  function lastTraining(history) {
    var last = history.filter(function (h) { return h.run; }).slice(-1)[0];
    return last ? history.filter(function (h) { return h.run === last.run; }) : [];
  }
  var lighterDay = {
    rule: 'lighter-day', scope: 'today',
    find: function (o) {
      var history = o.history, today = o.today, def = o.def;
      if (o.state.lighterDay === today || FT.history.trainedOn(history, today)) return null;
      var lightens = P.stepsOn(def, today).some(leftOutOnALighterDay);
      var training = lastTraining(history), rated = training.filter(function (h) { return h.effort != null; });
      if (!lightens || !rated.length) return null;
      var meanEffort = FT.stats.mean(rated.map(function (h) { return h.effort; }));
      if (meanEffort < LIGHTER.effort) return null;
      return { day: lastDay(training), evidence: { rated: rated.length, meanEffort: meanEffort } };
    },
    accept: function (o) { return { lighterDay: o.today }; },
  };

  var RULES = [burstsTwiceWeekly, moreTargeted, moreProse, lighterDay];

  // o: { history (the trainer's), state ({ targets, contrastPairs,
  // lighterDay }), def (the saved daily training), today (a day number) }.
  // Returns the suggestions that apply, in the rules' order: { rule, scope
  // ('programme' or 'today'), day (of the newest evidence), evidence, text }.
  function all(o) {
    return RULES.map(function (r) {
      var found = r.find(o);
      if (!found) return null;
      var s = { rule: r.rule, scope: r.scope, day: found.day, evidence: found.evidence };
      s.text = FT.fmt.suggestion(s);
      return s;
    }).filter(Boolean);
  }
  function ruleNamed(name) { return RULES.filter(function (r) { return r.rule === name; })[0]; }
  // What accepting the rule named changes in the settings now: { programme }
  // (a new definition; o.def is left as it is) or { lighterDay } (today's run
  // only); null when the rule no longer holds, e.g. on a programme edited
  // since the suggestion was shown.
  function accept(name, o) {
    var r = ruleNamed(name), found = r && r.find(o);
    return found ? r.accept(o, found) : null;
  }
  // Dismissals ([{ rule, day }], settings.dismissedSuggestions) with s dismissed: one per rule, its latest.
  function dismiss(dismissed, s) {
    return dismissed.filter(function (d) { return d.rule !== s.rule; }).concat([{ rule: s.rule, day: s.day }]);
  }
  // The suggestions not dismissed on the day of their evidence.
  function pending(list, dismissed) {
    return list.filter(function (s) { return !dismissed.some(function (d) { return d.rule === s.rule && d.day === s.day; }); });
  }

  FT.suggestions = { BURST_DAYS: BURSTS.days, LIGHTER_LEAVES_OUT: LIGHTER.leftOut, lighter: lighter, all: all, accept: accept, dismiss: dismiss, pending: pending,
    RULES: RULES.map(function (r) { return r.rule; }) };
})(globalThis.FT);
