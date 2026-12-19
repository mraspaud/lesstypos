// Words you stumble on (design choice, our own synthesis): a word is judged
// against what its letter sequences predict (FT.model), so a word whose
// difficulty is spread over several sequences, none of which stands out
// alone, can still be found and trained. Skilled typists produce familiar
// words as wholes (Logan & Crump 2011), so a word may hold a difficulty of
// its own.
(function (FT) {
  'use strict';
  // Design choice: a word of 3 letters or fewer is, with the space before it,
  // one sequence of up to 4 characters, which the sequence model judges.
  var MIN_LETTERS = 4;
  var EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

  // A word as it is known: case-folded, without the punctuation around it;
  // null for a word of fewer than MIN_LETTERS letters.
  function keyOf(target) {
    var key = String(target).replace(EDGE_PUNCTUATION, '').toLowerCase();
    return (key.match(/\p{L}/gu) || []).length >= MIN_LETTERS ? key : null;
  }
  // Where a word's letters lie in its target, in characters: [from, to).
  function lettersSpan(target) {
    var chars = Array.from(target), lead = (target.match(/^[^\p{L}\p{N}]*/u)[0]), trail = (target.match(/[^\p{L}\p{N}]*$/u)[0]);
    return [Array.from(lead).length, chars.length - Array.from(trail).length];
  }

  // The occurrences of words in an exercise's timing records (FT.timing):
  // [{ key, letters: the records of its letters that were typed }], in
  // order. counted(wordIndex): whether the word counts (a skipped word does
  // not, FT.session.skipped).
  function occurrences(records, counted) {
    var out = [], current = null;
    records.forEach(function (r) {
      if (!current || current.wordIndex !== r.wordIndex) {
        var key = counted(r.wordIndex) ? keyOf(r.word) : null;
        current = { wordIndex: r.wordIndex, span: key && lettersSpan(r.word), occurrence: key && { key: key, letters: [] } };
        if (key) out.push(current.occurrence);
      }
      if (current.occurrence && r.t !== null && r.pos >= current.span[0] && r.pos < current.span[1]) current.occurrence.letters.push(r);
    });
    return out;
  }

  // What the sequence model predicts of a keystroke (evaluation:
  // FT.judgement.evaluate's, before the exercise): { errorRate, mu } of its
  // longest context with at least opts.minN timed keystrokes, as the
  // fluency index predicts (FT.model.timedContext); null without one.
  // Design choices: a context whose keystrokes are over OWN_SHARE the
  // word's own occurrences so far (ownCount, against opts.rawCount(context),
  // its keystrokes in all) would predict the word from itself and hide its
  // difficulty, so a shorter one predicts it; the first letter is never
  // predicted from the letter alone, which mixes word starts with letters
  // inside words (FT.timing's two populations), but at the shortest from
  // its context with the space before it, even when the word makes it up.
  var OWN_SHARE = 0.25;
  function predictor(evaluation, opts) {
    return function (record, ownCount) {
      var full = record.ctx + record.ch, shortest = Math.min(record.wordInitial ? 2 : 1, full.length), fallback = null;
      for (var k = Math.min(FT.evidence.MAX_ORDER, full.length); k >= shortest; k--) {
        var c = evaluation.get(full.slice(-k));
        if (!c || c.latN < opts.minN) continue;
        if (ownCount <= OWN_SHARE * opts.rawCount(c.key)) return c;
        fallback = c;
      }
      return fallback;
    };
  }

  // An occurrence's cost against its prediction (predict: predictor's),
  // null when a letter has none (design choice: a word is judged against
  // what its letters predict, so it waits until the model knows them):
  // error, whether it holds a first-try error (1) or not (0), and
  // expectedError, the chance its keystrokes predict of one, as the model
  // treats keystrokes as independent: 1 - the product of their chances of
  // no error; and its clean keystrokes' log time ratios less their
  // contexts' (the session's scale cancels in the ratio), summed with
  // their squares. An occurrence is one trial, since the errors within one
  // word are not independent (design choice).
  function cost(letters, predict, ownCount) {
    var out = { error: 0, expectedError: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 }, noError = 1, errors = 0;
    var predicted = letters.map(function (r) { return predict(r, ownCount); });
    if (predicted.indexOf(null) >= 0) return null;
    letters.forEach(function (r, i) {
      var c = predicted[i];
      noError *= 1 - c.errorRate; errors += r.err;
      if (r.clean && r.logRatio != null && isFinite(r.logRatio)) {
        var residual = r.logRatio - c.mu;
        out.latencyCount++; out.latencySum += residual; out.latencySquares += residual * residual;
      }
    });
    out.error = Math.min(errors, 1); out.expectedError = 1 - noError;
    return out;
  }

  // The evidence of each word (state.words[key]): days, the tallies of its
  // latest KEPT_DAYS local days typed, oldest first, each { day, n
  // (occurrences), errors (those with an error), expected (the errors
  // expected, the sum of expectedError), latencyCount, latencySum,
  // latencySquares (its clean keystrokes' log ratios against their
  // contexts) }; old, the older days merged into one tally (its day the
  // occurrence-weighted mean), or null; worse, the days merged there that
  // did worse than predicted [in errors, in time] (dayWorse); session, [the
  // last session it was typed in, its occurrences there]; stage
  // (FT.stages). Design choice: 30 days apart, as such old typing weighs
  // little (FT.evidence's recency).
  var KEPT_DAYS = 30;
  var DAY_FIELDS = ['day', 'n', 'errors', 'expected', 'latencyCount', 'latencySum', 'latencySquares'];
  function emptyState() { return { words: {}, lastDay: 0 }; }
  function emptyTally(day) { return { day: day, n: 0, errors: 0, expected: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 }; }
  function wordOf(state, key) {
    return state.words[key] || (state.words[key] = { days: [], old: null, worse: [0, 0], session: null, stage: null });
  }
  function typedTimes(word) {
    return word.days.reduce(function (n, t) { return n + t.n; }, word.old ? word.old.n : 0);
  }
  function addCost(tally, c) {
    tally.n++; tally.errors += c.error; tally.expected += c.expectedError;
    tally.latencyCount += c.latencyCount; tally.latencySum += c.latencySum; tally.latencySquares += c.latencySquares;
  }
  function merged(a, b) {
    var out = emptyTally((a.day * a.n + b.day * b.n) / (a.n + b.n || 1));
    DAY_FIELDS.slice(1).forEach(function (f) { out[f] = a[f] + b[f]; });
    return out;
  }

  // Adds one exercise's typing (FT.timing records) to the evidence; predict:
  // predictor's, from the model before the exercise. meta: { day, session,
  // counted (counted(wordIndex): whether the word counts) }. Each keystroke
  // is predicted knowing the word's occurrences before the exercise, the
  // typing the model was built from.
  function ingest(state, records, meta, cfg, predict) {
    var day = Math.max(meta.day, state.lastDay), before = {};
    occurrences(records, meta.counted).forEach(function (o) {
      var word = state.words[o.key];
      if (!(o.key in before)) before[o.key] = word ? typedTimes(word) : 0;
      var c = cost(o.letters, predict, before[o.key]);
      if (!c) return;
      word = wordOf(state, o.key);
      addToDay(word, day, c);
      word.session = word.session && word.session[0] === meta.session ? [meta.session, word.session[1] + 1] : [meta.session, 1];
    });
    state.lastDay = day;
  }
  function addToDay(word, day, c) {
    var latest = word.days[word.days.length - 1];
    if (!latest || latest.day < day) word.days.push(latest = emptyTally(day));
    addCost(latest, c);
    while (word.days.length > KEPT_DAYS) {
      var oldest = word.days.shift(), worse = dayWorse(oldest);
      word.old = word.old ? merged(word.old, oldest) : oldest;
      word.worse = [word.worse[0] + worse.errors, word.worse[1] + worse.latency];
    }
  }

  // Replication by day (product decision: 2 separate days, cfg.minDays): a
  // day counts when it holds MIN_DAY_N occurrences or more of the word
  // (design choice: words repeat less often than sequences, whose days
  // need cfg.minDayN keystrokes) and the word did worse than predicted
  // that day: more occurrences with an error than expected, or a mean
  // time above its letters'.
  var MIN_DAY_N = 2;
  function dayWorse(t) {
    var counts = t.n >= MIN_DAY_N;
    return { errors: counts && t.errors > t.expected, latency: counts && t.latencyCount > 0 && t.latencySum > 0 };
  }

  // A word's typing weighted for recency, as a sequence's (FT.evidence):
  // each tally by 0.5^(later occurrences / cfg.halfLifeObs) times the
  // FSRS-shaped decay of its age in days (FT.stats.recencyWeight), for its
  // expected errors too; the judgement's evidence (FT.judgement).
  function tallies(word) { return word.old ? [word.old].concat(word.days) : word.days; }
  function aggregate(list, day, cfg) {
    var sum = { count: 0, errors: 0, expected: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 }, later = 0;
    for (var i = list.length - 1; i >= 0; i--) {
      var t = list[i], w = Math.pow(0.5, later / cfg.halfLifeObs) * FT.stats.recencyWeight(day - t.day, cfg.stabilityDays);
      sum.count += w * t.n; sum.errors += w * t.errors; sum.expected += w * t.expected;
      sum.latencyCount += w * t.latencyCount; sum.latencySum += w * t.latencySum; sum.latencySquares += w * t.latencySquares;
      later += t.n;
    }
    return sum;
  }
  function expectedRate(evidence) { return evidence.count > 0 ? evidence.expected / evidence.count : 0; }

  // The judgement of every word on `day`, as the sequences' (FT.judgement)
  // with the word's prediction in the place of the parent: the chance of an
  // occurrence with an error, beta-binomial with an empirical-Bayes prior
  // centred on the expected rate (Efron & Morris 1975), and the mean log
  // time ratio against its letters', a normal model centred on 0. Flagged
  // when credibly worse by the sequences' margins, replicated on cfg.minDays
  // days (dayWorse) and within the posterior FDR set of its kind among the
  // words alone (Müller, Parmigiani & Rice 2006), apart from the sequences;
  // only with cfg.minN (recency-weighted) occurrences or more.
  // Design choice: the prior strength of the error rates, estimated from
  // the words as the sequences' is, is held to 10-50 occurrences, so a word
  // typed a few dozen times can show its own difficulty when most words are
  // as their letters predict (the method of moments then puts it in the
  // thousands). In simulation (test/words.test.js), 50 found a word with 6%
  // errors per keystroke against 1% predicted, over 30 occurrences, in 11
  // runs of 12 and flagged no word typed as predicted; 20 or 30 flagged such
  // words, and 100 found the hard word in half the runs.
  // Limitation: the expected rate is bounded as a parent's is
  // (FT.judgement), so a word expected to hold an error more than half the
  // time is judged against one half.
  var WORD_PRIOR = { kappa: { fallback: 50, unbounded: 50, min: 10, max: 50 } };
  function evaluate(state, cfg, day) {
    var J = FT.judgement.items, out = {};
    var items = Object.keys(state.words).map(function (k) {
      var evidence = aggregate(tallies(state.words[k]), day, cfg);
      return { key: k, evidence: evidence, parentRate: expectedRate(evidence), parentMu: 0 };
    });
    var hyper = J.hyperFor(items, WORD_PRIOR);
    items.forEach(function (x) {
      var r = J.judge(x.evidence, x.parentRate, 0, hyper, cfg), e = x.evidence;
      if (r.insufficient) r.weak = r.hesitant = false;
      r.key = x.key; r.n = e.count; r.errors = e.errors; r.latN = e.latencyCount;
      out[x.key] = r;
    });
    J.replicate(out, function (k) { return daysWorse(state.words[k]); }, cfg);
    J.keepFdrSets(out);
    J.labelStates(out);
    var evidenceOf = {};
    items.forEach(function (x) { evidenceOf[x.key] = x.evidence; });
    return { all: out, get: function (k) { return out[k]; }, hyper: hyper,
      forStages: function (k) { return stagesView(state.words[k], evidenceOf[k], hyper, cfg); } };
  }

  // What the training stages read of a word (FT.stages), as of a sequence
  // (FT.judgement): the probabilities of a deficit of at least half the
  // margin that flags it, on all its typing and on its recent typing (null
  // without enough of it), each against its own prediction.
  function stagesView(word, all, hyper, cfg) {
    var recent = recentTyping(word, cfg);
    var deficits = function (e) { return FT.judgement.items.halfMarginDeficits(e, expectedRate(e), 0, hyper, cfg, true); };
    return { all: deficits(all), recent: recent && deficits(recent) };
  }
  // A word's recent typing, as a sequence's (FT.evidence.recentTyping): its
  // latest days, pooled, from the newest back until they hold at least
  // cfg.recentN occurrences on at least cfg.recentDays days; null until it
  // has typed that much in the days kept apart.
  function recentTyping(word, cfg) {
    var sum = { count: 0, errors: 0, expected: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 };
    for (var i = word.days.length - 1, days = 1; i >= 0; i--, days++) {
      var t = word.days[i];
      sum.count += t.n; sum.errors += t.errors; sum.expected += t.expected;
      sum.latencyCount += t.latencyCount; sum.latencySum += t.latencySum; sum.latencySquares += t.latencySquares;
      if (days >= cfg.recentDays && sum.count >= cfg.recentN) return sum;
    }
    return null;
  }

  // The stages after a session, as a sequence's (FT.stages.advance; no
  // waiting list for words). Design choice: a word's check passes when the
  // word is typed WORD_STAGES.reviewN times or more in the session (a
  // sequence's needs keystrokes in several distinct words).
  var WORD_STAGES = { reviewN: 2, reviewWords: 1 };
  function seenIn(word, session) {
    var n = word.session && word.session[0] === session ? word.session[1] : 0;
    return { count: n, distinctWords: n ? 1 : 0 };
  }
  function endSession(state, evaluation, meta, cfg) {
    var changes = [], stageCfg = Object.assign({}, cfg, { stages: WORD_STAGES });
    Object.keys(state.words).forEach(function (k) {
      var word = state.words[k], j = evaluation.get(k);
      if (!word.stage && !(j.weak || j.hesitant)) return;
      var item = { key: k, stage: word.stage, judged: j, view: function () { return evaluation.forStages(k); }, seen: seenIn(word, meta.session), waits: false };
      var change = FT.stages.advance(item, meta.day, stageCfg);
      if (change) changes.push(change);
      word.stage = item.stage;
    });
    return changes;
  }

  // The words to practise on `day`, as the sequences (FT.stages.trainingTargets):
  // those with more errors first, then by priority, the stage's demand x (1 +
  // the larger excess, in errors or time); a word's own frequency already
  // brought it to judgement, so it is not weighed again (design choice).
  function trainingTargets(state, evaluation, day) {
    var out = [];
    Object.keys(state.words).forEach(function (k) {
      var stage = state.words[k].stage, demand = FT.stages.demand(stage, day);
      if (!demand) return;
      var j = evaluation.get(k), excess = Math.max(0, j.errorRate / j.parentErrorRate - 1, j.latRel - 1);
      out.push({ key: k, kind: 'word', stage: stage.name, due: stage.name === 'consolidating' || stage.name === 'mastered',
        state: j.state, priority: demand * (1 + excess), excess: excess, errors: !!j.weak });
    });
    return out.sort(function (a, b) { return b.errors - a.errors || b.priority - a.priority; });
  }
  // The words one exercise trains: the first WORDS_PER_EXERCISE (design choice).
  var WORDS_PER_EXERCISE = 3;
  function forExercise(targets) { return targets.slice(0, WORDS_PER_EXERCISE); }
  // On how many days a word did worse than predicted: { errors, latency },
  // the days merged into its old tally included.
  function daysWorse(word) {
    var out = { errors: word.worse[0], latency: word.worse[1] };
    word.days.forEach(function (t) { var d = dayWorse(t); out.errors += d.errors; out.latency += d.latency; });
    return out;
  }

  // Stored form (design choice): each tally as an array in DAY_FIELDS'
  // order, its sums to 9 significant digits, far below any decision threshold.
  function sig9(x) { return x === 0 ? 0 : +x.toPrecision(9); }
  function packTally(t) { return DAY_FIELDS.map(function (f, i) { return i >= 3 ? sig9(t[f]) : t[f]; }); }
  function unpackTally(fields) {
    var t = {};
    DAY_FIELDS.forEach(function (f, i) { t[f] = fields[i]; });
    return t;
  }
  function pack(state) {
    var words = {};
    Object.keys(state.words).forEach(function (k) {
      var w = state.words[k], stored = { d: w.days.map(packTally), s: w.session };
      if (w.old) { stored.o = packTally(w.old); stored.w = w.worse; }
      if (w.stage) stored.g = w.stage;
      words[k] = stored;
    });
    return { words: words, lastDay: state.lastDay };
  }
  function unpack(stored) {
    if (!stored) return emptyState();
    var state = { words: {}, lastDay: stored.lastDay };
    Object.keys(stored.words).forEach(function (k) {
      var w = stored.words[k];
      state.words[k] = { days: w.d.map(unpackTally), old: w.o ? unpackTally(w.o) : null, worse: w.w || [0, 0], session: w.s, stage: w.g || null };
    });
    return state;
  }

  FT.words = { MIN_LETTERS: MIN_LETTERS, KEPT_DAYS: KEPT_DAYS, keyOf: keyOf, occurrences: occurrences, predictor: predictor, cost: cost,
    emptyState: emptyState, ingest: ingest, evaluate: evaluate, endSession: endSession, trainingTargets: trainingTargets, forExercise: forExercise,
    WORDS_PER_EXERCISE: WORDS_PER_EXERCISE, pack: pack, unpack: unpack };
})(globalThis.FT);
