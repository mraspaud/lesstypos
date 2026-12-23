// Consolidation stages of trained contexts (design choice, in the spirit of
// spaced repetition): weak -> improving -> consolidating (checks at intervals
// growing in calendar days) -> mastered, with retention checks; failures send
// a context back. The stage sets how much practice a context gets.
// The intervals count local calendar days (FT.days), the day recorded on each
// session, not sessions: in spacing research the gap between study episodes
// that serves retention best grows with how long it must last (Cepeda et al.
// 2006, a meta-analysis of distributed practice; Cepeda et al. 2008), so for
// retention over weeks it is a day or more, and many sessions within one day
// give no such gap. Both studied verbal learning (the 2008 study, trivia
// facts), not typing, and both varied a single gap between two study
// sessions, so they say nothing for an expanding schedule such as doubling;
// the evidence on expanding against equal spacing is mixed (Karpicke &
// Roediger 2007). Practice spread over days also served typists learning a
// keyboard (Baddeley & Longman 1978, see FT.programme). The schedule itself
// is a design choice.
// A newly confirmed context drawn for the waiting list (FT.effect) is first
// waiting: no practice for FT.effect.WAITING_DAYS calendar days, then it
// joins training (weak, or improving if no longer flagged) (user decision: a
// waiting-list control).
(function (FT) {
  'use strict';

  // Design choices: a check needs reviewN keystrokes of the context in
  // reviewWords distinct words in one session; the first check is due
  // firstIntervalDays after consolidation starts (the next day), and each
  // passed check multiplies the interval by intervalGrowth (doubles it);
  // mastered once a check passes
  // masterySpanDays (a week) or more after the first passed check, so on at
  // least 2 separate days.
  var STAGE_CFG = Object.freeze({ reviewN: 10, reviewWords: 3, firstIntervalDays: 1, intervalGrowth: 2, masterySpanDays: 7 });

  // Consolidating and mastered contexts are checked on a schedule.
  function scheduled(name) { return name === 'consolidating' || name === 'mastered'; }

  // obs: { flagged (on all its typing), suspect (suspected worse on its
  // recent typing; see endSession), cleared (shown fixed by it),
  // noLongerWorse (neither flagged nor suspected on all its typing),
  // localN, localWords, day (the session's local day, FT.days.number),
  // waits (drawn for the waiting list) }
  // A flagged context enters training; once in training, its recent typing
  // moves it too (user decision, 8 Dec): a weak one starts improving when
  // it is no longer worse on all its typing, or when its recent typing
  // shows it fixed, even while all its typing still flags it (graduates);
  // only a deficit that is flagged and also suspected in its recent typing
  // sends a later stage back to weak.
  function next(stage, obs, cfg) {
    var c = Object.assign({}, STAGE_CFG, cfg && cfg.stages);
    var name = stage ? stage.name : null;
    if (name === 'waiting') return obs.day < stage.joins ? stage : next({ name: 'weak' }, obs, cfg);
    if (!stage) return !obs.flagged ? null : obs.waits ? { name: 'waiting', joins: obs.day + FT.effect.WAITING_DAYS } : { name: 'weak' };
    if (obs.flagged && obs.suspect && name !== 'weak') return stageNamed('weak', scheduled(name) || stage.regressed);
    if (name === 'weak') return graduates(obs) ? stageNamed('improving', stage.regressed) : stage;
    var reviewed = obs.localN >= c.reviewN && obs.localWords >= c.reviewWords;
    if (name === 'improving') {
      if (!reviewed || obs.suspect) return stage;
      return { name: 'consolidating', interval: c.firstIntervalDays, due: obs.day + c.firstIntervalDays };
    }
    if (obs.day < stage.due || !reviewed) return stage;
    if (obs.suspect) return { name: 'improving', regressed: true };
    return passedCheck(stage, obs.day, c);
  }

  // A weak context leaves intensive practice once it is no longer worse on
  // all its typing (as before recent typing was judged), or once its recent
  // typing shows it fixed in a session that typed it (user decision, 8 Dec:
  // sooner, never later).
  function graduates(obs) { return obs.noLongerWorse || (obs.cleared && obs.localN > 0); }

  // A stage without a schedule, marked when the context came back to it.
  function stageNamed(name, regressed) { return regressed ? { name: name, regressed: true } : { name: name }; }

  // A context that passed its check on day: due again after twice the days
  // since its last check (or since consolidation started), at least twice
  // the planned interval, so a check passed after a long absence waits long
  // too (user decision; in the spirit of Anki, which credits a late review
  // with part of its delay, whereas SM-2 does not; counting the whole gap is
  // a design choice). A due day is always a later day, so each pass is on a
  // day of its own.
  function passedCheck(stage, day, c) {
    var lastChecked = stage.due - stage.interval;
    var interval = c.intervalGrowth * Math.max(stage.interval, day - lastChecked), firstPassed = FT.valueOr(stage.firstPassed, day);
    var mastered = day - firstPassed >= c.masterySpanDays;
    return { name: mastered ? 'mastered' : 'consolidating', interval: interval, due: day + interval, firstPassed: firstPassed };
  }

  var DEMAND = { waiting: 0, weak: 1, improving: 0.6, consolidating: 0.3, mastered: 0.15 };
  function demand(stage, day) {
    if (!stage) return 0;
    if (scheduled(stage.name) && day < stage.due) return 0;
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

  // What the stages read of a context (design choices, hysteresis), from the
  // probabilities of a deficit of at least half the flag margin
  // (FT.judgement's forStages): suspected worse when its recent typing (all
  // its typing, while it has too little recent typing) shows one, in errors
  // or in time, with a probability over SUSPECT_P; shown fixed (cleared)
  // when, not suspected, on each measure its recent typing or all its
  // typing shows one with a probability under CLEARED_P. In between, neither.
  var SUSPECT_P = 0.8, CLEARED_P = 0.2, MEASURES = ['errors', 'time'];
  function readings(view) {
    var now = view.recent || view.all;
    var lowest = function (m) { return view.recent ? Math.min(view.all[m], view.recent[m]) : view.all[m]; };
    var suspect = MEASURES.some(function (m) { return now[m] > SUSPECT_P; });
    return { suspect: suspect, cleared: !suspect && MEASURES.every(function (m) { return lowest(m) < CLEARED_P; }) };
  }
  // A context with too few keystrokes, or none beyond its parent's, is not
  // judged: it holds nothing back.
  var UNJUDGED = { suspect: false, cleared: true };
  // Suspected worse on all its typing, as the stages read it before recent
  // typing was judged: a probability over SUSPECT_P of more errors, or of
  // more time, with an estimated excess of at least half the flag margin.
  function suspectedOnAll(j, cfg) {
    return (j.pWorse > SUSPECT_P && j.errorRate - j.parentErrorRate >= cfg.minErrAbs / 2) ||
      (!j.lateKey && j.pSlower > SUSPECT_P && j.latRel >= 1 + (cfg.minLatRel - 1) / 2);
  }

  // Updates the stages after a training session, using the overall
  // judgement (evaluation, FT.judgement), the judgement of each context's
  // recent typing (evaluation.forStages; all its typing while it has too
  // little recent typing) and this session's own observations of each
  // context. meta: { session, day, drawable (the session may put newly
  // confirmed contexts on the waiting list), waits (key -> whether the
  // waiting list draws that context, FT.effect.waits) }. Returns the changes.
  function endSession(state, evaluation, meta, cfg) {
    var changes = [];
    Object.keys(state.contexts).forEach(function (k) {
      var c = state.contexts[k], j = evaluation.get(k);
      if (!j || (!c.stage && !(j.weak || j.hesitant))) return;
      var item = { key: k, stage: c.stage, judged: j, view: function () { return evaluation.forStages(k); }, seen: observedIn(c, meta.session),
        waits: !!meta.drawable && !c.stage && meta.waits(k) };
      var change = advance(item, meta.day, cfg);
      if (change) changes.push(change);
      c.stage = item.stage;
    });
    return changes;
  }
  // One item's stage after a session, set on item: { key, stage, judged
  // (its judgement), view() (what the stages read of it, forStages), seen
  // (this session's { count, distinctWords }), waits }. Returns the change,
  // or null.
  function advance(item, day, cfg) {
    var j = item.judged, unjudged = j.insufficient || j.redundant, flagged = j.weak || j.hesitant;
    var read = unjudged ? UNJUDGED : readings(item.view());
    var nx = next(item.stage, { flagged: flagged, suspect: read.suspect, cleared: read.cleared,
      noLongerWorse: !flagged && (unjudged || !suspectedOnAll(j, cfg)),
      localN: item.seen.count, localWords: item.seen.distinctWords, day: day, waits: item.waits }, cfg);
    var from = item.stage ? item.stage.name : null, to = nx ? nx.name : null;
    item.stage = nx;
    return from !== to ? { key: item.key, from: from, to: to, reason: j.state, reasons: reasonsOf(j) } : null;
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
      out.push({ key: k, stage: c.stage.name, due: scheduled(c.stage.name),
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
    var chosen = byKind(targets.filter(function (t) { return !t.due; }), EXERCISE_TARGETS.training).concat(reviews);
    return targets.filter(function (t) { return chosen.indexOf(t) >= 0; });
  }
  // `places` of the targets in training (not due), in their order: about
  // EXERCISE_TARGETS.errors in EXERCISE_TARGETS.training with more errors,
  // the rest of the other kind, each kind filling the places the other cannot.
  function byKind(training, places) {
    var errors = training.filter(function (t) { return t.errors; }), others = training.filter(function (t) { return !t.errors; });
    var errorPlaces = Math.max(Math.round(places * EXERCISE_TARGETS.errors / EXERCISE_TARGETS.training), places - others.length);
    var chosen = errors.slice(0, errorPlaces);
    return chosen.concat(others.slice(0, places - chosen.length));
  }

  FT.stages = { DEFAULTS: STAGE_CFG, next: next, demand: demand, endSession: endSession, advance: advance, trainingTargets: trainingTargets, forExercise: forExercise, byKind: byKind };
})(globalThis.FT);
