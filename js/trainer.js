// Trainer: orchestrates exercises end to end and owns the derived profile.
// Raw sessions are processed deterministically by process(), both live and
// when rebuilding the profile from stored raw sessions.
(function (FT) {
  'use strict';
  var feeds = FT.exercises.feeds;

  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  // A session, for the sequence statistics, is one programme run or one
  // standalone exercise (user decision), on one local day: a run that
  // crosses midnight starts a new session, so a consolidation check
  // (FT.stages) sees only its own day's typing (design choice). Only
  // exercises that feed the sequence model advance the clock.
  function sessionClock(saved) {
    var count = saved.sessionCount || 0, lastRun = saved.lastRun || null, lastDay = FT.valueOr(saved.lastRunDay, null);
    function sessionFor(run, day) { return run && run === lastRun && day === lastDay ? count : count + 1; }
    return {
      advance: function (run, day) { count = sessionFor(run, day); lastRun = run; lastDay = day; return count; },
      sessionCount: function () { return count; },
      lastRun: function () { return lastRun; },
      lastRunDay: function () { return lastDay; },
    };
  }

  function create(opts) {
    opts = opts || {};
    var settings = opts.settings || {};
    var lang = (opts.profile && opts.profile.lang) || opts.lang || 'en';
    var corpus = opts.corpus || FT.corpus.get(lang);
    var p = opts.profile || {};
    var model = p.model ? FT.model.fromJSON(p.model) : FT.model.create();
    var words = FT.words.create(p.words || null, model.config);
    var subs = FT.subs.create(p.subs || null);
    var difficulty = FT.difficulty.create(p.difficulty, { max: corpus.size });
    var bursts = FT.bursts.create(p.bursts || null);
    var effect = FT.effect.create(p.effect || null, model);
    var clock = sessionClock(p);
    var seed = opts.seed || 1;
    var history = p.history || []; // compact per-exercise summaries
    var now = opts.now || function () { return Date.now(); };

    function targets() {
      return model.trainingTargets({ day: FT.days.number(now()), freq: corpus.freqWeight });
    }
    // The words in training, those holding a sequence that waits its turn
    // held back (FT.words.heldBack).
    function wordTargets() { var day = FT.days.number(now()); return words.trainingTargets(day, effect.waitingSequences(day)); }
    function heldWords() { var day = FT.days.number(now()); return words.heldBack(day, effect.waitingSequences(day)); }
    // The words on the Focus list: those that train, then those held back.
    function focusWords() { return wordTargets().concat(heldWords()); }

    // The conditions' comparison (thousands of resamples) changes only with
    // the history or its tags.
    var tagChanges = 0, comparison = null;
    function conditions() {
      var key = history.length + ':' + tagChanges;
      if (!comparison || comparison.key !== key) comparison = { key: key, rows: FT.conditions.compare(history) };
      return comparison.rows;
    }

    var exercisesMade = 0;
    function exerciseSeed() { return seed + 7919 * (++exercisesMade) + 31 * history.length; }

    // o: { type, pinned, text, batch, run }; FT.exercises builds the words.
    function newExercise(o) {
      return FT.exercises.build({
        corpus: corpus, frontier: difficulty.state().frontier, nextSeed: exerciseSeed,
        trainingTargets: targets, contrastPairs: contrastPairs, wordTargets: wordTargets,
      }, o);
    }
    // The contrast pairs of the confirmed slip pairs in training
    // (FT.contrast): those waiting their turn (FT.effect) get no contrast words.
    function contrastPairs() {
      var waiting = effect.waitingNow(FT.days.number(now()));
      return FT.contrast.inTraining(subs.confirmedPairs(), function (r) { return waiting.indexOf(FT.effect.itemKey.pair(r.expected, r.actual)) >= 0; });
    }

    // The raw record of an exercise (its identity fixed here); processing it
    // is a separate step, so the record can wait for its effort rating.
    function record(input) {
      var raw = {
        id: input.id || uid(), schema: FT.SCHEMA, type: input.type, lang: lang,
        startedAt: input.startedAt, endedAt: input.endedAt || undefined, day: FT.days.number(input.startedAt), durationMs: input.durationMs,
        effort: input.effort == null ? null : input.effort,
        macros: (settings.macros || []).slice(),
        accents: settings.accents !== false,
        run: input.run || null,
        tags: input.tags && input.tags.length ? input.tags.slice() : undefined,
        set: input.set || null,
        planMs: input.planMs || null,
        words: input.words.map(function (w) { return { target: w.target, stream: w.stream.map(FT.codec.withRoundedTime), meta: w.meta || null }; }),
        keys: (input.keys || []).map(FT.codec.withRoundedTime),
        vocab: { manual: !!difficulty.state().manual, frontier: difficulty.state().frontier },
        waitingList: FT.effect.WAITING_LIST,
      };
      if (input.text) raw.text = { id: input.text.id, from: input.text.from, to: FT.books.placeReached(input.text.from, input.words) };
      // rounded as the streams are, so the word that ends a round stays in it
      if (input.rounds) raw.rounds = input.rounds.map(function (r) { return { start: FT.codec.roundTime(r.start), end: FT.codec.roundTime(r.end) }; });
      return raw;
    }
    function finish(input) {
      var raw = record(input);
      return { raw: raw, summary: process(raw) };
    }

    // Processing a raw session: measure what happened, describe it, let the
    // learners (model, substitutions, burst target, difficulty) update, and
    // record a history entry. Deterministic, so replaying raw sessions
    // rebuilds the same profile.
    function process(raw) {
      var moment = fluencyMoment(raw.type), index = moment === 'before' ? fluencyIndex(raw) : null;
      var session = feeds(raw.type, 'sequences') ? clock.advance(raw.run || raw.id, raw.day) : clock.sessionCount();
      if (raw.vocab) applyVocabulary(raw.vocab);
      var m = measure(raw, model.evaluate({ day: raw.day }));
      var summary = describe(raw, m);
      var outcome = learn(raw, session, m, summary);
      // Observed before the items it confirms are enrolled: the exercise that
      // confirms an item is among its days before, as in the model's evidence.
      if (outcome.split) observeEffect(raw, m, outcome.split);
      if (FT.effect.drawsFor('sequence', raw.waitingList)) enrolNewSequences(raw, outcome);
      if (feeds(raw.type, 'substitutions')) enrolNewPairs(raw);
      withOutcome(summary, outcome, difficulty.state().frontier);
      var entry = historyEntry(raw, m, summary);
      history.push(entry);
      if (moment === 'after') index = fluencyIndex(raw);
      FT.history.withFluency(entry, index);
      return summary;
    }

    // What an exercise shows of the enrolled items (FT.effect): its slips and
    // targets, and its sequences as the evidence measured them (split).
    function observeEffect(raw, m, split) {
      var seen = FT.effect.tally({ words: m.words, analyses: m.analyses, options: m.options });
      effect.observe(Object.assign(seen, { sequences: split.measured, practice: split.chosen }), raw.day);
    }

    // The sequences that got a stage in a stamped exercise join the effect
    // measure (FT.effect), waiting as their stage says.
    function enrolNewSequences(raw, outcome) {
      outcome.stageChanges.forEach(function (c) { if (!c.from) effect.enrol({ kind: 'sequence', key: c.key, reasons: c.reasons }, raw.day, c.to === 'waiting'); });
    }
    // The slip pairs confirmed for the first time join it too (the effect
    // measure decides each item once): drawn (FT.effect.waits) when the
    // exercise is stamped with a waiting list that takes slip pairs, and
    // otherwise trained, outside the comparison, as they were confirmed
    // before it.
    function enrolNewPairs(raw) {
      subs.confirmedPairs().forEach(function (r) {
        var spec = { kind: 'pair', expected: r.expected, actual: r.actual };
        if (FT.effect.drawsFor('pair', raw.waitingList)) effect.enrol(spec, raw.day, FT.effect.waits(FT.effect.itemKey.pair(r.expected, r.actual)));
        else effect.exempt(spec, raw.day);
      });
    }
    function sequenceWaits(key) { return FT.effect.waits(FT.effect.itemKey.sequence(key)); }

    // The experimental fluency index (FT.fluency) is computed once per
    // exercise, from the model and the history as they stand: 'after' an
    // exercise that feeds the model (its own timing in the scale), 'before' a
    // benchmark trial, so the index never rests on the trial it is checked
    // against; other exercises get none.
    function fluencyMoment(type) { return type === 'benchmark' ? 'before' : feeds(type, 'sequences') ? 'after' : null; }
    // The reference is typed with the multi-letter keys declared for the
    // latest exercise.
    function fluencyIndex(raw) {
      return FT.fluency.index(model.evaluate({ day: raw.day }), history, FT.fluency.reference(corpus, raw.macros), { minN: model.config.minN });
    }

    // Fixes the vocabulary at `frontier`, or releases it (null), at time
    // `at`; returns the event, raw data for the store, which a rebuild
    // replays in order.
    // Fixes (frontier) or releases (null) the vocabulary: the event to store,
    // or null when the vocabulary already is so.
    function setVocabulary(frontier, at) {
      var now = difficulty.state();
      if (frontier == null ? !now.manual : now.manual && now.frontier === frontier) return null;
      difficulty.override(frontier);
      return { at: at, frontier: frontier };
    }
    // A fixed vocabulary is part of what happened; replaying it keeps a
    // rebuild faithful (also for exercises stored before vocabulary events).
    function applyVocabulary(v) {
      if (v.manual) difficulty.override(v.frontier);
      else if (difficulty.state().manual) difficulty.override(null);
    }

    // A raw session is analysed with the settings it was typed with.
    function analysisOptions(raw) {
      return { macros: raw.macros, equivalence: FT.text.equivalence({ accents: raw.accents }) };
    }

    // judged: the model's judgement before this exercise, for what is timed
    // against it (the pace and hesitation); left out for a past exercise,
    // whose judgements are in its history entry.
    // A skipped word (FT.session.skipped) is timed but counts in nothing else.
    function measure(raw, judged) {
      var options = analysisOptions(raw);
      var allAnalyses = FT.align.analyzeWords(raw.words, options);
      var tm = FT.timing.extract(raw.words, allAnalyses), expected = judged && expectedRatio(judged);
      var counts = raw.words.map(function (w) { return !FT.session.skipped(w, options.equivalence); });
      var counted = function (x, i) { return counts[i]; };
      var words = raw.words.filter(counted), analyses = allAnalyses.filter(counted);
      // Speed bursts: speed over the words finished inside the typing rounds,
      // over the rounds' duration (not the rests, not a partial last round).
      var activeMs = raw.durationMs, scored = analyses;
      if (raw.rounds) {
        activeMs = raw.rounds.reduce(function (a, r) { return a + (r.end - r.start); }, 0);
        scored = analyses.filter(function (an, i) {
          return raw.rounds.some(function (r) { return FT.bursts.finishedWithin(words[i], r.start, r.end); });
        });
      }
      var random = analyses.filter(function (an, i) { var meta = words[i].meta; return meta && meta.source === 'random'; });
      return {
        late: FT.keyevents.lateKeys(raw.keys, raw.words, options),
        options: options, words: words, counted: function (wordIndex) { return counts[wordIndex]; }, tm: tm, analyses: analyses, pairs: FT.timing.commonPairStats(tm.records.filter(FT.effect.measuredRecord)), expected: expected,
        pace: expected && FT.fluency.pace(tm.records, expected), pause: FT.timing.pauseTime(tm, raw.durationMs),
        metrics: FT.metrics.summarize(scored, { durationMs: activeMs }),
        random: FT.metrics.summarize(random, { durationMs: 0 }),
      };
    }

    // Expected time ratio of a keystroke: from its longest context with
    // enough timing evidence (1 = the session's typical interval for its
    // population, the geometric mean of the trimmed clean intervals).
    function expectedRatio(ev) {
      return function (r) { return FT.model.timeRatio(ev, r.ctx + r.ch, model.config.minN); };
    }

    function describe(raw, m, known) {
      var sources = {};
      m.words.forEach(function (w) { var s = (w.meta && w.meta.source) || 'other'; sources[s] = (sources[s] || 0) + 1; });
      return {
        id: raw.id, type: raw.type, startedAt: raw.startedAt, durationMs: raw.durationMs, effort: raw.effort,
        metrics: m.metrics,
        random: { words: m.random.words, firstAttemptAccuracy: m.random.firstAttemptAccuracy },
        hesitationRate: known && 'hesitationRate' in known ? known.hesitationRate : FT.timing.hesitationRate(m.tm.records, m.expected),
        rhythmCv: FT.timing.rhythmCv(m.tm.records),
        rollover: FT.keyevents.rollover(raw.keys, { exclude: m.late.codes }),
        lateKeys: m.late.chars,
        timeline: FT.exerciseStats.timeline(m.words, m.analyses),
        keyStats: FT.exerciseStats.keyStats(m.words, m.analyses, m.options),
        baseline: m.tm.baseline,
        sources: sources,
      };
    }

    // The learners an exercise feeds update from it; returns what they
    // decided: stage changes (of sequences, and of words), burst rounds and
    // the vocabulary decision, and the exercise's measured split
    // (FT.evidence.ingest). Words feed on what the sequences fed on, each
    // against the model before the exercise. The effect measure enrols no
    // words: they have no waiting list (design choice); a word is held back
    // while a sequence inside it waits (wordTargets).
    function learn(raw, session, m, description) {
      var outcome = { stageChanges: [], wordChanges: [], difficulty: null };
      if (feeds(raw.type, 'sequences')) {
        words.ingest(m.tm.records, { session: session, day: raw.day, counted: m.counted }, model);
        outcome.split = model.ingest(m.tm.records, { session: session, day: raw.day, late: m.late, measured: FT.effect.measuredRecord });
        outcome.stageChanges = model.endSession({ session: session, day: raw.day, drawable: FT.effect.drawsFor('sequence', raw.waitingList), waits: sequenceWaits });
        outcome.wordChanges = words.endSession({ session: session, day: raw.day });
      }
      if (feeds(raw.type, 'substitutions')) subs.ingest(m.analyses, {
        equivalence: m.options.equivalence, exercise: raw.type, session: session, t: raw.startedAt, confirms: slipEvidenceIn(raw, m.words),
      });
      if (feeds(raw.type, 'burstTarget') && raw.rounds) outcome.rounds = bursts.apply(m.words, m.analyses, raw.rounds, history, raw.startedAt);
      if (feeds(raw.type, 'difficulty')) {
        outcome.difficulty = difficulty.update(Object.assign(FT.difficulty.evidence(m.words, m.analyses, corpus.rankOf), {
          words: m.metrics.words, hesitationRate: description.hesitationRate, rhythmCv: description.rhythmCv, effort: raw.effort, at: raw.startedAt,
        }));
      }
      return outcome;
    }
    // Whether a word's slips are evidence for confirming a slip pair: not in
    // an exercise that feeds no slip evidence (speed bursts), nor in a
    // contrast word, chosen to tell a pair apart (user decision).
    function slipEvidenceIn(raw, words) {
      var exerciseConfirms = feeds(raw.type, 'slipEvidence');
      return function (i) { var meta = words[i].meta; return exerciseConfirms && !(meta && meta.contrast); };
    }
    function withOutcome(summary, outcome, frontier) {
      summary.stageChanges = outcome.stageChanges;
      summary.wordChanges = outcome.wordChanges || [];
      summary.difficulty = outcome.difficulty;
      if (outcome.rounds) summary.rounds = outcome.rounds;
      summary.frontier = frontier;
      return summary;
    }

    function historyEntry(raw, m, summary) {
      return FT.history.entry(raw, {
        metrics: m.metrics, random: m.random, commonPairs: m.pairs, wordStartMs: FT.timing.wordStartMs(m.tm.records),
        pace: m.pace, correction: m.tm.correction, pause: m.pause,
        hesitationRate: summary.hesitationRate, rhythmCv: summary.rhythmCv, rollover: summary.rollover, keyStats: summary.keyStats,
        frontier: summary.frontier, vocabularyDecision: summary.difficulty, burstRounds: summary.rounds,
      });
    }

    // A past exercise's summary again, from its raw record: measured anew,
    // with that day's decisions and judgements taken from its history entry.
    // Nothing is learned.
    function summarize(raw) {
      var entry = history.filter(function (h) { return h.id === raw.id; })[0] || {};
      var summary = describe(raw, measure(raw), { hesitationRate: entry.hesitationRate });
      return withOutcome(summary, { stageChanges: [], difficulty: entry.vocabularyDecision || null, rounds: entry.burstRounds }, entry.frontier);
    }

    return {
      newExercise: newExercise, record: record, finish: finish, process: process, summarize: summarize, targets: targets, wordTargets: wordTargets, setVocabulary: setVocabulary,
      explain: function (key) { return model.explain(key, { day: FT.days.number(now()) }); },
      evaluate: function () { return model.evaluate({ day: FT.days.number(now()) }); },
      explainWord: function (key) {
        var why = FT.words.explain(words.state(), model.config, words.evaluate(FT.days.number(now())), key);
        var held = heldWords().filter(function (w) { return w.key === key; })[0];
        return why && Object.assign(why, { waitsFor: held ? held.waitsFor : [] });
      },
      heldWords: heldWords, focusWords: focusWords,
      evaluateWords: function () { return words.evaluate(FT.days.number(now())); },
      substitutions: function (o) { return subs.matrix(o); },
      prematureSlips: function (o) { return subs.premature(o); },
      slipsApart: function (o) { return subs.apart(o); },
      confirmedPairs: function () { return subs.confirmedPairs(); },
      contrastPairs: contrastPairs,
      swaps: function (o) { return subs.swaps(o); },
      difficulty: difficulty, model: model, corpus: corpus,
      bursts: { target: function () { return bursts.peek(history); },
        reference: function () { return FT.bursts.relaxedMedian(history); } },
      history: function () { return history; },
      // Tags typed after the exercises were processed (the raw records get them too).
      tag: function (ids, tags) {
        tagChanges++;
        history.forEach(function (h) { if (ids.indexOf(h.id) >= 0) h.tags = tags.length ? tags.slice() : undefined; });
      },
      conditions: conditions,
      // Is training helping? Trained against waiting items, today (FT.effect).
      effect: function () { return effect.report(FT.days.number(now())); },
      profile: function () {
        return { lang: lang, modelVersion: FT.MODEL_VERSION, sessionCount: clock.sessionCount(), lastRun: clock.lastRun(), lastRunDay: clock.lastRunDay(), model: model.toJSON(), words: words.toJSON(), subs: subs.toJSON(),
          difficulty: difficulty.toJSON(), bursts: bursts.toJSON(), effect: effect.toJSON(), history: history };
      },
    };
  }

  // Replays raw sessions into a fresh profile, with the vocabulary events
  // (opts.vocabularyEvents, setVocabulary's) in order: each before the
  // exercises that ended after it. A vocabulary fixed before such events were
  // stored carries over from opts.previous.
  function rebuild(raws, opts) {
    var sorted = raws.slice().sort(function (a, b) { return a.startedAt - b.startedAt; });
    var events = ((opts && opts.vocabularyEvents) || []).slice().sort(function (a, b) { return a.at - b.at; });
    var lang = (sorted[0] && sorted[0].lang) || (opts && opts.previous && opts.previous.lang) || (opts && opts.lang);
    var t = create(Object.assign({}, opts, { profile: null, previous: null }, lang ? { lang: lang } : {}));
    var applyUntil = function (time) { while (events.length && events[0].at < time) t.difficulty.override(events.shift().frontier); };
    sorted.forEach(function (r) { applyUntil(endOf(r)); t.process(r); });
    applyUntil(Infinity);
    var prev = opts && opts.previous && opts.previous.difficulty;
    if (prev) t.difficulty.override(prev.manual ? prev.frontier : null);
    return t;
  }

  function endOf(raw) { return raw.endedAt || raw.startedAt + (raw.durationMs || 0); }
  function needsRebuild(profile) { return !!profile && profile.modelVersion !== FT.MODEL_VERSION; }

  FT.trainer = { create: create, rebuild: rebuild, needsRebuild: needsRebuild };
})(globalThis.FT);
