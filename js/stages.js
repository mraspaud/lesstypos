// Consolidation stages of trained contexts (design choice, in the spirit of
// spaced repetition): weak -> improving -> consolidating (intervals growing
// in sessions) -> mastered, with retention checks; failures send a context
// back. The stage sets how much practice a context gets.
// A newly confirmed context drawn for the waiting list (FT.effect) is first
// waiting: no practice for FT.effect.WAITING_DAYS calendar days, then it
// joins training (weak, or improving if no longer flagged) (user decision: a
// waiting-list control).
(function (FT) {
  'use strict';

  // obs: { flagged, suspect, localN, localWords, session, day, waits (drawn
  // for the waiting list) }
  var STAGE_CFG = { reviewN: 10, reviewWords: 3, firstIntervalDays: 1, masteryPasses: 2, masterySpanDays: 7 };
  function next(stage, obs, cfg) {
    var c = Object.assign({}, STAGE_CFG, cfg && cfg.stages);
    var name = stage ? stage.name : null;
    if (name === 'waiting') return obs.day < stage.joins ? stage : next({ name: 'weak' }, obs, cfg);
    if (!stage && obs.flagged && obs.waits) return { name: 'waiting', joins: obs.day + FT.effect.WAITING_DAYS };
    if (obs.flagged) {
      if (name === 'weak') return stage;
      var out = { name: 'weak' };
      if (name === 'consolidating' || name === 'mastered' || (stage && stage.regressed)) out.regressed = true;
      return out;
    }
    if (!stage) return null;
    var reviewed = obs.localN >= c.reviewN && obs.localWords >= c.reviewWords;
    if (name === 'weak') {
      if (obs.suspect) return stage;
      var imp = { name: 'improving' };
      if (stage.regressed) imp.regressed = true;
      return imp;
    }
    if (name === 'improving') {
      if (!reviewed || obs.suspect) return stage;
      return { name: 'consolidating', interval: c.firstIntervalDays, due: obs.day + c.firstIntervalDays };
    }
    // consolidating / mastered
    if (obs.day < stage.due || !reviewed) return stage;
    if (obs.suspect) return { name: 'improving', regressed: true };
    var interval = stage.interval * 2, passes = (stage.passes || 0) + 1, firstPassed = FT.valueOr(stage.firstPassed, obs.day);
    var mastered = passes >= c.masteryPasses && obs.day - firstPassed >= c.masterySpanDays;
    return { name: mastered ? 'mastered' : 'consolidating', interval: interval, due: obs.day + interval, passes: passes, firstPassed: firstPassed };
  }

  var DEMAND = { waiting: 0, weak: 1, improving: 0.6, consolidating: 0.3, mastered: 0.15 };
  function demand(stage, day) {
    if (!stage) return 0;
    if ((stage.name === 'consolidating' || stage.name === 'mastered') && day < stage.due) return 0;
    return DEMAND[stage.name] || 0;
  }

  // What a session showed of a context: its keystrokes and distinct words.
  function observedIn(c, session) {
    var seen = { count: 0, distinctWords: 0 };
    for (var i = 0; i < c.buckets.length; i++) {
      if (c.buckets[i].session === session) { seen.count += c.buckets[i].count; seen.distinctWords += c.buckets[i].distinctWords; }
    }
    return seen;
  }

  // Updates the stages after a training session, using the overall
  // judgement (evaluation, FT.judgement) plus this session's own
  // observations of each context. meta: { session, day, drawable (the
  // session may put newly confirmed contexts on the waiting list), waits
  // (key -> whether the waiting list draws that context, FT.effect.waits) }.
  // Returns the changes.
  function endSession(state, evaluation, meta, cfg) {
    var changes = [];
    Object.keys(state.contexts).forEach(function (k) {
      var c = state.contexts[k], j = evaluation.get(k);
      if (!j) return;
      var seen = observedIn(c, meta.session);
      if (!c.stage && !(j.weak || j.hesitant)) return;
      var usable = !j.insufficient && !j.redundant;
      var suspect = usable && (
        (j.pWorse > 0.8 && j.errorRate - j.parentErrorRate >= cfg.minErrAbs / 2) ||
        (j.pSlower > 0.8 && j.latRel >= 1 + (cfg.minLatRel - 1) / 2));
      var nx = next(c.stage, { flagged: j.weak || j.hesitant, suspect: suspect,
        localN: seen.count, localWords: seen.distinctWords, session: meta.session, day: meta.day,
        waits: !!meta.drawable && !c.stage && meta.waits(k) }, cfg);
      var from = c.stage ? c.stage.name : null, to = nx ? nx.name : null;
      if (from !== to) changes.push({ key: k, from: from, to: to, reason: j.state, reasons: reasonsOf(j) });
      c.stage = nx;
    });
    return changes;
  }

  // Why a context is flagged, by the measure it is worse on: errors (weak)
  // and time (hesitant).
  function reasonsOf(j) { return (j.weak ? ['errors'] : []).concat(j.hesitant ? ['time'] : []); }

  // Contexts to practise now: errors before slowness (user decision), the
  // contexts judged weak first, then the rest; each kind by priority =
  // demand(stage) x (1 + excess cost) x frequency weight. when: { day, freq }.
  function trainingTargets(state, evaluation, when) {
    var freq = when.freq || function () { return 1; };
    var out = [];
    Object.keys(state.contexts).forEach(function (k) {
      var c = state.contexts[k];
      var d = demand(c.stage, when.day);
      if (!d) return;
      var j = evaluation.get(k);
      var excess = Math.max(0, j.errorRate / j.parentErrorRate - 1, j.latRel - 1);
      out.push({ key: k, stage: c.stage.name, due: c.stage.name === 'consolidating' || c.stage.name === 'mastered',
        state: j.state, priority: d * (1 + excess) * freq(k), excess: excess, errors: !!j.weak });
    });
    out.sort(function (a, b) { return b.errors - a.errors || b.priority - a.priority; });
    return out;
  }

  // The targets one exercise trains, from trainingTargets' list, in its
  // order. Design choices: due reviews and the others are chosen apart, so
  // reviews keep their place however many contexts are in training; among
  // the others, up to EXERCISE_TARGETS.errors with more errors and the rest
  // of EXERCISE_TARGETS.training of the other kind, each kind filling the
  // places the other cannot.
  var EXERCISE_TARGETS = { training: 10, errors: 7, reviews: 10 };
  function forExercise(targets) {
    var reviews = targets.filter(function (t) { return t.due; }).slice(0, EXERCISE_TARGETS.reviews);
    var training = targets.filter(function (t) { return !t.due; });
    var errors = training.filter(function (t) { return t.errors; }), others = training.filter(function (t) { return !t.errors; });
    var errorPlaces = Math.max(EXERCISE_TARGETS.errors, EXERCISE_TARGETS.training - others.length);
    var chosen = errors.slice(0, errorPlaces);
    chosen = chosen.concat(others.slice(0, EXERCISE_TARGETS.training - chosen.length), reviews);
    return targets.filter(function (t) { return chosen.indexOf(t) >= 0; });
  }

  FT.stages = { DEFAULTS: STAGE_CFG, next: next, demand: demand, endSession: endSession, trainingTargets: trainingTargets, forExercise: forExercise };
})(globalThis.FT);
