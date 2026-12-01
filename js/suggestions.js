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
  function copy(def) { return JSON.parse(JSON.stringify(def)); }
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
    evidence: function (history, state, def) {
      var step = stepOf(def, 'bursts');
      if (!step || !step.enabled || step.days) return null;
      var bursts = recent(history, ['bursts']), relaxed = recent(history, ['relaxed']);
      if (bursts.length < AT_LEAST || relaxed.length < AT_LEAST) return null;
      var burstWpm = median(bursts, 'wpm'), relaxedWpm = median(relaxed, 'wpm'), burstAccuracy = median(bursts, 'firstAttemptAccuracy');
      if (burstWpm / relaxedWpm < BURSTS.above || burstAccuracy < BURSTS.accuracy) return null;
      return { day: lastDay(bursts.concat(relaxed)), evidence: { bursts: bursts.length, relaxed: relaxed.length, burstWpm: burstWpm, relaxedWpm: relaxedWpm,
        ratio: burstWpm / relaxedWpm, burstAccuracy: burstAccuracy, minutes: step.minutes } };
    },
    change: function (def) { stepOf(def, 'bursts').days = BURSTS.days.slice(); },
  };

  var RULES = [burstsTwiceWeekly];

  // history: the trainer's; state: { targets, contrastPairs, lighterDay };
  // def: the saved daily training; today: a day number. Returns the
  // suggestions that apply, in the rules' order: { rule, scope ('programme'
  // or 'today'), day (of the newest evidence), evidence, text }.
  function suggestions(history, state, def, today) {
    return RULES.map(function (r) {
      var found = r.evidence(history, state, def, today);
      if (!found) return null;
      var s = { rule: r.rule, scope: r.scope, day: found.day, evidence: found.evidence };
      s.text = FT.fmt.suggestion(s);
      return s;
    }).filter(Boolean);
  }
  function ruleOf(s) { return RULES.filter(function (r) { return r.rule === s.rule; })[0]; }
  // What accepting s changes in the settings: { programme } (a new
  // definition; def is left as it is).
  function accept(s, def) {
    var changed = copy(def);
    ruleOf(s).change(changed);
    return { programme: changed };
  }
  // Dismissals ([{ rule, day }]) with s dismissed: one per rule, its latest.
  function dismiss(dismissed, s) {
    return dismissed.filter(function (d) { return d.rule !== s.rule; }).concat([{ rule: s.rule, day: s.day }]);
  }
  // The suggestions not dismissed on the day of their evidence.
  function pending(list, dismissed) {
    return list.filter(function (s) { return !dismissed.some(function (d) { return d.rule === s.rule && d.day === s.day; }); });
  }

  Object.assign(P, { BURST_DAYS: BURSTS.days, suggestions: suggestions, accept: accept, dismiss: dismiss, pending: pending,
    SUGGESTION_RULES: RULES.map(function (r) { return r.rule; }) });
})(globalThis.FT);
