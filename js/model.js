// Sequence model: the evidence per typing context (FT.evidence), its
// judgement (FT.judgement) and the consolidation stages (FT.stages), behind
// one object that the trainer keeps in the profile.
(function (FT) {
  'use strict';
  // Design choices, except minDays and minDayN (user decision, 8 Dec:
  // replicated on 2 separate days, with at least 3 occurrences each):
  //   stabilityDays, halfLifeObs     recency weighting (FT.evidence);
  //   minN, minDayN                  keystrokes to judge a context, and to count
  //                                  a day towards replication;
  //   pFlag                          posterior probability of a deficit to flag;
  //   minErrAbs, minErrRel, minLatRel  the smallest excess that matters, in error
  //                                  rate (absolute and relative) and time ratio;
  //   minErrNLong, minErrOrder       keystrokes (recency-weighted) to confirm
  //                                  errors on a sequence of minErrOrder
  //                                  characters or more (user decision, 24
  //                                  Dec 2026: such sequences typed only a
  //                                  little wait for more evidence; 40 was
  //                                  proposed from a split-half check of one
  //                                  typist's typing and chosen by the user,
  //                                  a design choice; FT.judgement);
  //   recentN, recentDays            a context's recent typing, which moves its
  //                                  training stage: its latest keystrokes, at
  //                                  least recentN on at least recentDays days
  //                                  (user decision, 8 Dec: about 20, on at
  //                                  least 2 days; FT.evidence.recentTyping);
  //   maxExamples                    example words kept per context;
  //   exactSessions, block, bigAfter, bigBlock  compaction (FT.evidence);
  //   measuredDays                   how long the measured split is kept: as
  //                                  far back as the effect measure reaches.
  var DEFAULTS = {
    stabilityDays: 30, halfLifeObs: 60, minN: 8, minDays: 2, minDayN: 3, pFlag: 0.95, minErrAbs: 0.005, minErrRel: 1.25, minErrNLong: 40, minErrOrder: 3,
    minLatRel: 1.10, recentN: 20, recentDays: 2, maxExamples: 12, exactSessions: 24, block: 8, bigAfter: 120, bigBlock: 64, measuredDays: FT.effect.WAITING_DAYS,
  };

  function create(opts, stored) {
    var cfg = Object.assign({}, DEFAULTS, opts || {});
    var st = FT.evidence.unpack(stored) || FT.evidence.emptyState();
    // The judgement changes only with the day asked about or new evidence
    // (the stages never feed back into it), so it is computed once per
    // (day, ingest).
    var changes = 0, cached = null;
    function evaluate(when) {
      var day = when && when.day != null ? when.day : st.lastDay;
      if (!cached || cached.day !== day || cached.changes !== changes) {
        cached = { day: day, changes: changes, evaluation: FT.judgement.evaluate(st, cfg, day) };
      }
      return cached.evaluation;
    }
    return {
      // Returns the exercise's measured split with meta.measured (FT.evidence.ingest).
      ingest: function (records, meta) { changes++; return FT.evidence.ingest(st, records, meta, cfg); },
      measuredWithin: function (key, from, to) { return FT.evidence.measuredWithin(st, key, from, to, cfg); },
      evaluate: evaluate,
      explain: function (key, when) { return FT.judgement.explain(st, cfg, evaluate(when), key); },
      endSession: function (meta) { return FT.stages.endSession(st, evaluate({ day: meta.day }), meta, cfg); },
      trainingTargets: function (when) { return FT.stages.trainingTargets(st, evaluate({ day: when.day }), when); },
      // How many keystrokes a context holds in all, unweighted (FT.words).
      rawCount: function (key) {
        var c = st.contexts[key];
        return c ? c.buckets.reduce(function (n, b) { return n + b.count; }, 0) : 0;
      },
      config: cfg,
      state: function () { return st; },
      toJSON: function () { return { state: FT.evidence.pack(st) }; },
    };
  }

  // The longest context of a keystroke with at least minN timed keystrokes,
  // or null. full: the characters before the keystroke, then the keystroke;
  // shorter suffixes are the backoff (as in the judgement).
  function timedContext(evaluation, full, minN) {
    for (var k = Math.min(FT.evidence.MAX_ORDER, full.length); k >= 1; k--) {
      var c = evaluation.get(full.slice(-k));
      if (c && c.latN >= minN) return c;
    }
    return null;
  }

  // The time ratio of a timed context to its population's centre: exp(mu);
  // 1 without one (taken as typical).
  function ratioOf(context) { return context ? Math.exp(context.mu) : 1; }
  // A keystroke's time ratio: its timed context's.
  function timeRatio(evaluation, full, minN) { return ratioOf(timedContext(evaluation, full, minN)); }

  // The stored evidence, judged with the code's settings (a profile's old
  // stored settings are ignored); opts: overrides, for tests.
  function fromJSON(j, opts) { return create(opts, j.state); }

  FT.model = { create: create, fromJSON: fromJSON, timedContext: timedContext, ratioOf: ratioOf, timeRatio: timeRatio, DEFAULTS: DEFAULTS, MAX_ORDER: FT.evidence.MAX_ORDER };
})(globalThis.FT);
