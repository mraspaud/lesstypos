// Suggestions for the daily training (user decision: the programme explains
// and suggests; nothing changes until the typist accepts). Each rule reads
// the typist's own evidence and, when it applies, proposes one change with
// its numbers and one sentence (FT.fmt.suggestion). The rules and their
// thresholds are design choices.
// An accepted or dismissed suggestion stays hidden until there is new evidence.
(function (FT) {
  'use strict';
  var P = FT.programme;

  // Design choices: the last RECENT exercises of each kind, at least
  // AT_LEAST of them.
  var RECENT = 5, AT_LEAST = 3;

  // A suggestion accepted or dismissed (its record: { rule, mark }) comes
  // back only on new evidence (user decision). Each rule's record says what
  // a suggestion stores (markOf its evidence), what of the evidence now is
  // compared with it (nowOf) and when that is new.
  // A window of recent exercises is new once its first exercise started
  // after the last of the window it was handled on.
  function startTimes(window) { return window.map(function (h) { return h.startedAt; }); }
  var windowRecord = {
    markOf: function (found) { return Math.max.apply(null, startTimes(found.window)); },
    nowOf: function (found) { return Math.min.apply(null, startTimes(found.window)); },
    isNew: function (now, mark) { return now > mark; },
    clean: function (mark) { return typeof mark === 'number' && isFinite(mark) ? mark : null; },
  };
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

  // Bursts 2 days a week (design choice): speed bursts well above relaxed
  // speed, at the accuracy a burst round needs to count as met
  // (FT.bursts.MIN_ACC), may need less time, and the time can go elsewhere.
  // No study we know of tested practising one part of typing on fewer days:
  // Baddeley & Longman 1978 spread a fixed amount of practice over days, which
  // does not address this. The 1.15× bar and the days are design choices.
  var BURSTS = { above: 1.15, accuracy: FT.bursts.MIN_ACC, days: [1, 4] };
  var burstsTwiceWeekly = {
    rule: 'bursts-twice-weekly', scope: 'programme', record: windowRecord,
    find: function (o) {
      var step = enabledStep(o.def, 'bursts'), history = o.history;
      if (!step || step.days) return null;
      var bursts = recent(history, ['bursts']), relaxed = recent(history, ['relaxed']);
      if (bursts.length < AT_LEAST || relaxed.length < AT_LEAST) return null;
      var burstWpm = median(bursts, 'wpm'), relaxedWpm = median(relaxed, 'wpm'), burstAccuracy = median(bursts, 'firstAttemptAccuracy');
      if (burstWpm / relaxedWpm < BURSTS.above || burstAccuracy < BURSTS.accuracy) return null;
      return { window: bursts.concat(relaxed), evidence: { days: BURSTS.days.slice(), bursts: bursts.length, relaxed: relaxed.length, burstWpm: burstWpm, relaxedWpm: relaxedWpm,
        ratio: burstWpm / relaxedWpm, burstAccuracy: burstAccuracy, minutes: step.minutes } };
    },
    accept: function (o) { return changed(o.def, function (def) { stepOf(def, 'bursts').days = BURSTS.days.slice(); }); },
  };

  // More targeted time: slip pairs or sequences with more errors in
  // training (errors before slowness, FT.stages) get targeted practice of
  // TARGETED.minutes, taken from relaxed practice down to TARGETED.relaxedFloor
  // minutes at most (design choices).
  var TARGETED = { minutes: 5, relaxedFloor: 3 };
  // The slip pairs and the sequences with more errors in training, by name.
  function inTraining(state) {
    return state.contrastPairs.map(function (p) { return 'pair:' + p.expected + '>' + p.actual; })
      .concat(state.targets.filter(FT.focus.withErrors).map(function (t) { return 'sequence:' + t.key; })).sort();
  }
  function fromRelaxed(def, extra) {
    var relaxed = enabledStep(def, 'relaxed');
    return relaxed ? Math.max(0, Math.min(extra, relaxed.minutes - TARGETED.relaxedFloor)) : 0;
  }
  var moreTargeted = {
    rule: 'more-targeted', scope: 'programme',
    // New: a slip pair or sequence with more errors joins training.
    record: {
      markOf: function (found) { return found.inTraining; },
      nowOf: function (found) { return found.inTraining; },
      isNew: function (now, mark) { return now.some(function (k) { return mark.indexOf(k) < 0; }); },
      clean: function (mark) { return Array.isArray(mark) && mark.every(function (k) { return typeof k === 'string'; }) ? mark.slice() : null; },
    },
    find: function (o) {
      var step = enabledStep(o.def, 'targeted');
      var pairs = o.state.contrastPairs.length, sequences = o.state.targets.filter(FT.focus.withErrors).length;
      if (!step || step.minutes >= TARGETED.minutes || !(pairs || sequences)) return null;
      return { inTraining: inTraining(o.state), evidence: { pairs: pairs, sequences: sequences, minutes: step.minutes, toMinutes: TARGETED.minutes,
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

  // More prose: prose credibly less accurate (first try) than relaxed
  // practice, by more than PROSE.gap, gets PROSE.extra more minutes. The
  // exercises are compared one by one, so the spread between them counts:
  // the last 5 prose against the last 5 relaxed (the warm-up's words are
  // easier), P > PROSE.probability under Welch's t (FT.stats.welchAbove).
  // Its capitals and punctuation are named as a cause only when, prose
  // exercise by exercise, their presses are credibly less accurate (P >
  // PROSE.probability) than its other presses. Design choices: the gap, the
  // probability, the comparison and the minutes.
  var PROSE = { gap: 0.005, probability: 0.9, extra: 2 };
  function accuracies(entries) { return entries.map(function (h) { return h.firstAttemptAccuracy; }); }
  var CAPITAL_OR_PUNCTUATION = /^(\p{Lu}|[^\p{L}\p{N}\s])$/u;
  // Per prose exercise, the accuracy (first try) of its capitals and
  // punctuation and of its other presses (its keyPresses, FT.exerciseStats).
  function pressAccuracies(entries) {
    var special = [], other = [];
    entries.forEach(function (h) {
      var s = [0, 0], o = [0, 0], keys = h.keyPresses || {};
      Object.keys(keys).forEach(function (k) {
        var into = CAPITAL_OR_PUNCTUATION.test(k) ? s : o;
        into[0] += keys[k][0]; into[1] += keys[k][1];
      });
      if (s[0] && o[0]) { special.push(1 - s[1] / s[0]); other.push(1 - o[1] / o[0]); }
    });
    return { special: special, other: other };
  }
  function capitalsAndPunctuationWorse(prose) {
    var p = pressAccuracies(prose);
    return p.special.length >= AT_LEAST && FT.stats.welchAbove(p.other, p.special, 0) > PROSE.probability;
  }
  var moreProse = {
    rule: 'more-prose', scope: 'programme', record: windowRecord,
    find: function (o) {
      var step = enabledStep(o.def, 'prose'), history = o.history;
      if (!step || step.minutes + PROSE.extra > P.MAX_MINUTES) return null;
      var prose = recent(history, ['prose']), relaxed = recent(history, ['relaxed']);
      if (prose.length < AT_LEAST || relaxed.length < AT_LEAST) return null;
      var probability = FT.stats.welchAbove(accuracies(relaxed), accuracies(prose), PROSE.gap);
      if (!(probability > PROSE.probability)) return null;
      return { window: prose.concat(relaxed), evidence: { prose: prose.length, relaxed: relaxed.length,
        proseAccuracy: FT.stats.mean(accuracies(prose)), relaxedAccuracy: FT.stats.mean(accuracies(relaxed)), probability: probability,
        capitalsAndPunctuation: capitalsAndPunctuationWorse(prose), minutes: step.minutes, toMinutes: step.minutes + PROSE.extra } };
    },
    accept: function (o) {
      return changed(o.def, function (def) { var step = stepOf(def, 'prose'); step.minutes = Math.min(P.MAX_MINUTES, step.minutes + PROSE.extra); });
    },
  };

  // A lighter day: the day after a training, or the day after that
  // (LIGHTER.withinDays), whose rated exercises took effort LIGHTER.effort
  // or more on average (4, demanding: constant concentration), today's run
  // leaves out the most demanding steps, speed bursts and targeted practice
  // (design choices); the saved programme stays. Not while today's run can
  // be resumed (it keeps its steps), nor when it would leave out nothing, or
  // everything, today.
  var LIGHTER = { effort: 4, withinDays: 2, leftOut: ['bursts', 'targeted'] };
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
    // New: another training.
    record: {
      markOf: function (found) { return found.run; },
      nowOf: function (found) { return found.run; },
      isNew: function (now, mark) { return now !== mark; },
      clean: function (mark) { return typeof mark === 'string' ? mark : null; },
    },
    find: function (o) {
      var history = o.history, today = o.today;
      if (o.state.lighterDay === today || o.state.resumable || FT.history.trainedOn(history, today)) return null;
      var steps = P.stepsOn(o.def, today), leftOut = steps.filter(leftOutOnALighterDay).map(function (st) { return st.type; });
      if (!leftOut.length || leftOut.length === steps.length) return null;
      var training = lastTraining(history), rated = training.filter(function (h) { return h.effort != null; });
      if (!rated.length || today - FT.days.number(training[0].startedAt) > LIGHTER.withinDays) return null;
      var meanEffort = FT.stats.mean(rated.map(function (h) { return h.effort; }));
      if (meanEffort < LIGHTER.effort) return null;
      return { run: training[0].run, evidence: { rated: rated.length, meanEffort: meanEffort, leftOut: leftOut } };
    },
    accept: function (o) { return { lighterDay: o.today }; },
  };

  var RULES = [burstsTwiceWeekly, moreTargeted, moreProse, lighterDay];

  // o: { history (the trainer's), state ({ targets, contrastPairs,
  // lighterDay, resumable (today's run can be resumed) }), def (the saved
  // daily training), today (a day number) }. Returns the suggestions that
  // apply, in the rules' order: { rule, scope ('programme' or 'today'),
  // evidence, mark and now (what its record keeps and compares), text }.
  function all(o) {
    return RULES.map(function (r) {
      var found = r.find(o);
      if (!found) return null;
      var s = { rule: r.rule, scope: r.scope, evidence: found.evidence, mark: r.record.markOf(found), now: r.record.nowOf(found) };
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
  // Records (settings.handledSuggestions) with s accepted or dismissed: one per rule, the latest.
  function handled(records, s) {
    return records.filter(function (d) { return d.rule !== s.rule; }).concat([{ rule: s.rule, mark: s.mark }]);
  }
  // The suggestions not handled, or handled on evidence since renewed.
  function pending(list, records) {
    return list.filter(function (s) {
      var d = records.filter(function (x) { return x.rule === s.rule; })[0];
      return !d || ruleNamed(s.rule).record.isNew(s.now, d.mark);
    });
  }
  // Records read from storage: a known rule and a mark of its shape each, the latest per rule.
  function cleanRecords(list) {
    return (Array.isArray(list) ? list : []).reduce(function (kept, d) {
      var r = d && ruleNamed(d.rule), mark = r ? r.record.clean(d.mark) : null;
      return mark == null ? kept : handled(kept, { rule: d.rule, mark: mark });
    }, []);
  }

  FT.suggestions = { lighter: lighter, all: all, accept: accept, handled: handled, pending: pending, cleanRecords: cleanRecords,
    RULES: RULES.map(function (r) { return r.rule; }) };
})(globalThis.FT);
