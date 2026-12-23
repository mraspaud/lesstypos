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

  // A word as it is known: case-folded, without the punctuation around it,
  // its typographic characters as their accepted ASCII equivalents (FT.text:
  // can’t is can't); null for a word of fewer than MIN_LETTERS letters.
  var canon = FT.text.equivalence({ accents: false }).canon;
  function keyOf(target) {
    var key = fold(String(target).replace(EDGE_PUNCTUATION, ''));
    return (key.match(/\p{L}/gu) || []).length >= MIN_LETTERS ? key : null;
  }
  // Text as words are known: case-folded, its typographic characters as
  // their ASCII equivalents (a word sought finds its key).
  function fold(text) { return Array.from(text).map(canon).join('').toLowerCase(); }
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
  // word's own (its occurrences so far, ownCount, times how often the word
  // holds the context), against opts.rawCount(context), its keystrokes in
  // all, would predict the word from itself and hide its difficulty, so a
  // shorter one predicts it; the first letter is never predicted from the
  // letter alone, which mixes word starts with letters inside words
  // (FT.timing's two populations), but at the shortest from its context
  // with the space before it, even when the word makes it up.
  // Limitation: both counts are raw, while the estimates are weighted for
  // recency, so a word typed much of late weighs more in them than its
  // share says.
  var OWN_SHARE = 0.25;
  function predictor(evaluation, opts) {
    return function (record, ownCount) {
      var full = record.ctx + record.ch, shortest = Math.min(record.wordInitial ? 2 : 1, full.length), fallback = null;
      for (var k = Math.min(FT.evidence.MAX_ORDER, full.length); k >= shortest; k--) {
        var c = evaluation.get(full.slice(-k));
        if (!c || c.latN < opts.minN) continue;
        if (ownCount * timesIn(' ' + record.word, c.key) <= OWN_SHARE * opts.rawCount(c.key)) return c;
        fallback = c;
      }
      return fallback;
    };
  }
  // How often `part` occurs in `text`, overlaps included.
  function timesIn(text, part) {
    var n = 0;
    for (var i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) n++;
    return n;
  }

  // An occurrence's cost against its prediction (predict: predictor's),
  // null when a letter has none (design choice: a word is judged against
  // what its letters predict, so it waits until the model knows them):
  // error, whether it holds a first-try error (1) or not (0), and
  // expectedError, the chance its keystrokes predict of one, as the model
  // treats keystrokes as independent: 1 - the product of their chances of
  // no error; and its time, the mean log time ratio of its clean keystrokes
  // less their contexts' (the session's scale cancels in the ratio), as
  // latencyCount 1 (0 without a clean keystroke), latencySum and
  // latencySquares. Design choice: an occurrence is one trial for its
  // errors and one measure of its time, since the keystrokes of one word
  // are not independent (a word typed in a slow moment is slow
  // throughout). Its keystrokes are trimmed as the sequence model trims a
  // context's (Van Selst & Jolicoeur 1994, FT.evidence), here among them,
  // on their ratios to their contexts' (design choice), so that, as for
  // sequences, one long pause is an outlier and not the word's time.
  function cost(letters, predict, ownCount) {
    var predicted = letters.map(function (r) { return predict(r, ownCount); });
    if (predicted.indexOf(null) >= 0) return null;
    var noError = 1, errors = 0, residuals = [];
    letters.forEach(function (r, i) {
      var c = predicted[i];
      noError *= 1 - c.errorRate; errors += r.err;
      if (r.clean && r.logRatio != null && isFinite(r.logRatio)) residuals.push(r.logRatio - c.mu);
    });
    var time = FT.stats.mean(FT.stats.vjTrimLog(residuals));
    return { error: Math.min(errors, 1), expectedError: 1 - noError,
      latencyCount: time === null ? 0 : 1, latencySum: time || 0, latencySquares: time === null ? 0 : time * time };
  }

  // The evidence of each word (state.words[key]): days, the tallies of its
  // latest KEPT_DAYS local days typed, oldest first, each { day, n
  // (occurrences), errors (those with an error), expected (the errors
  // expected, the sum of expectedError), latencyCount, latencySum,
  // latencySquares (its clean keystrokes' log ratios against their
  // contexts), worse (once its day is over: whether it did worse that day
  // [in errors, in time] as 1 or 0, worseOnDay) }; old, the older days merged
  // into one tally (its day the occurrence-weighted mean), or null; worse,
  // the days merged there that did worse [in errors, in time]; session,
  // [the last session it was typed in, its occurrences there]; stage
  // (FT.stages). state.pooled: every word's typing on the latest day
  // (state.lastDay), pooled. Design choice: 30 days apart, as such old
  // typing weighs little (FT.evidence's recency).
  var KEPT_DAYS = 30;
  var DAY_FIELDS = ['day', 'n', 'errors', 'expected', 'latencyCount', 'latencySum', 'latencySquares'], SUM_FIELDS = DAY_FIELDS.slice(1);
  function emptyState() { return { words: {}, lastDay: 0, pooled: emptyTally(0) }; }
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
  // a + weight x b (by default 1), and a - b, over SUM_FIELDS, on a's day.
  function plus(a, b, weight) {
    var out = { day: a.day }, w = FT.valueOr(weight, 1);
    SUM_FIELDS.forEach(function (f) { out[f] = a[f] + w * b[f]; });
    return out;
  }
  function minus(a, b) { return plus(a, b, -1); }
  function merged(a, b) { return Object.assign(plus(a, b), { day: (a.day * a.n + b.day * b.n) / (a.n + b.n || 1) }); }

  // Adds one exercise's typing (FT.timing records) to the evidence; predict:
  // predictor's, from the model before the exercise. meta: { day, session,
  // counted (counted(wordIndex): whether the word counts) }. Each keystroke
  // is predicted knowing the word's occurrences before the exercise, the
  // typing the model was built from. An exercise dated before the latest
  // day joins it (days only move forward); a later one settles it.
  function ingest(state, records, meta, cfg, predict) {
    if (meta.day > state.lastDay) { settleLastDay(state, meta.day); letGoOfForgotten(state, cfg); }
    var day = state.lastDay, before = {};
    occurrences(records, meta.counted).forEach(function (o) {
      var word = state.words[o.key];
      if (!(o.key in before)) before[o.key] = word ? typedTimes(word) : 0;
      var c = cost(o.letters, predict, before[o.key]);
      if (!c) return;
      word = wordOf(state, o.key);
      addToDay(word, day, c);
      addCost(state.pooled, c);
      word.session = word.session && word.session[0] === meta.session ? [meta.session, word.session[1] + 1] : [meta.session, 1];
    });
  }
  function addToDay(word, day, c) {
    var latest = word.days[word.days.length - 1];
    if (!latest || latest.day < day) word.days.push(latest = emptyTally(day));
    addCost(latest, c);
    while (word.days.length > KEPT_DAYS) {
      var oldest = word.days.shift();
      word.worse = [word.worse[0] + oldest.worse[0], word.worse[1] + oldest.worse[1]];
      word.old = word.old ? merged(word.old, oldest) : plus(oldest, emptyTally(0));
    }
  }
  // The latest day is over: each word typed on it keeps whether it did
  // worse than the other words that day.
  function settleLastDay(state, day) {
    Object.keys(state.words).forEach(function (k) {
      var days = state.words[k].days, latest = days[days.length - 1];
      if (latest && latest.day === state.lastDay) latest.worse = worseOnDay(latest, state.pooled);
    });
    state.lastDay = day;
    state.pooled = emptyTally(day);
  }

  // Design choice: the evidence of a word typed fewer than cfg.minN times,
  // none of it in the KEPT_DAYS days before the latest, is let go, unless the word is
  // in training: it would need minN occurrences more to be judged, and by
  // then such old typing weighs little (recency). So the words kept stay
  // bounded by those typed of late.
  function letGoOfForgotten(state, cfg) {
    Object.keys(state.words).forEach(function (k) {
      var word = state.words[k], latest = word.days[word.days.length - 1];
      if (!word.stage && state.lastDay - latest.day > KEPT_DAYS && typedTimes(word) < cfg.minN) delete state.words[k];
    });
  }

  // Replication by day (product decision: 2 separate days, cfg.minDays): a
  // day counts when it holds MIN_DAY_N occurrences or more of the word
  // (design choice: words repeat less often than sequences, whose days
  // need cfg.minDayN keystrokes) and the word did worse against its letters
  // than the other words that day against theirs (as a sequence is
  // compared with its parent's other typing that day): more errors than
  // expected, in proportion, or more time. Returns [in errors, in time],
  // each 1 or 0, for a word's tally t of a day whose typing pooled is.
  var MIN_DAY_N = 2;
  function worseOnDay(t, pooled) {
    var rest = minus(pooled, t), counts = t.n >= MIN_DAY_N;
    var errors = counts && rest.expected > 0 && t.errors * rest.expected > t.expected * rest.errors;
    var latency = counts && t.latencyCount > 0 && rest.latencyCount > 0 && t.latencySum / t.latencyCount > rest.latencySum / rest.latencyCount;
    return [+errors, +latency];
  }
  // On how many days a word did worse: { errors, latency }, the days merged
  // into its old tally and the latest day, so far, included.
  function daysWorse(state, word) {
    var out = { errors: word.worse[0], latency: word.worse[1] };
    word.days.forEach(function (t) {
      var worse = t.worse || worseOnDay(t, state.pooled);
      out.errors += worse[0]; out.latency += worse[1];
    });
    return out;
  }

  // A word's typing weighted for recency, as a sequence's (FT.evidence):
  // each tally by 0.5^(later occurrences / cfg.halfLifeObs) times the
  // FSRS-shaped decay of its age in days (FT.stats.recencyWeight), for its
  // expected errors too; as the judgement's evidence (FT.judgement), whose
  // count is n.
  function tallies(word) { return word.old ? [word.old].concat(word.days) : word.days; }
  function aggregate(list, day, cfg) {
    var sum = emptyTally(day), later = 0;
    for (var i = list.length - 1; i >= 0; i--) {
      var t = list[i];
      sum = plus(sum, t, Math.pow(0.5, later / cfg.halfLifeObs) * FT.stats.recencyWeight(day - t.day, cfg.stabilityDays));
      later += t.n;
    }
    return asEvidence(sum);
  }
  function asEvidence(sum) { return Object.assign({ count: sum.n }, sum); }
  function expectedRate(evidence) { return evidence.n > 0 ? evidence.expected / evidence.n : 0; }

  // A word's prediction as the other words bear it out (design choice, as a
  // sequence is judged against its parent's estimate without its own
  // typing): errors, the other words' errors over the errors expected of
  // them (each plus 1, so that few words leave it near 1), which scales the
  // errors expected; centre, the other words' mean log time ratio against
  // their letters. So what the prediction misses for every word alike flags
  // none. In the backup of 11 Dec, untrimmed, the keystrokes of words were
  // on average about 9% slower than their contexts predicted; trimmed as
  // the model trims (cost), their occurrences were about 2% slower. own,
  // all: a word's evidence, all words'.
  function calibration(own, all) {
    var rest = minus(all, own);
    return { errors: (rest.errors + 1) / (rest.expected + 1), centre: rest.latencyCount > 0 ? rest.latencySum / rest.latencyCount : 0 };
  }

  // The judgement of every word on `day`, as the sequences' (FT.judgement)
  // with the word's calibrated prediction in the place of the parent: the
  // chance of an occurrence with an error, beta-binomial with a prior
  // centred on the expected rate, and the mean log time ratio against its
  // letters', a normal model centred on the other words'. Flagged when
  // credibly worse by the sequences' margins, replicated on cfg.minDays
  // days (worseOnDay) and within the posterior FDR set of its kind among
  // the words alone (Müller, Parmigiani & Rice 2006), apart from the
  // sequences; only with cfg.minN (recency-weighted) occurrences or more.
  // Design choice: the prior strength of the error rates is held to at most
  // 50 occurrences (at least 10). Estimated by the method of moments as the
  // sequences' is, it comes out above when most words are as their letters
  // predict (about 70 on the backup of 11 Dec, unbounded in simulation), so
  // in effect it is a fixed strength of 50, chosen for power: not an
  // empirical-Bayes prior in the sense of Efron & Morris (1975), and the
  // posterior FDR of 5% holds only as far as this chosen prior does.
  // tools/word_simulation.js compares strengths (prior: another in its
  // place).
  // Limitation: the expected rate is bounded as a parent's is
  // (FT.judgement), so a word expected to hold an error more than half the
  // time is judged against one half.
  var WORD_PRIOR = { kappa: { fallback: 50, unbounded: 50, min: 10, max: 50 } };
  function evaluate(state, cfg, day, prior) {
    var J = FT.judgement.items, out = {}, byKey = {}, all = emptyTally(day);
    var items = Object.keys(state.words).map(function (k) {
      var x = byKey[k] = { key: k, evidence: aggregate(tallies(state.words[k]), day, cfg) };
      all = plus(all, x.evidence);
      return x;
    });
    items.forEach(function (x) {
      x.calibration = calibration(x.evidence, all);
      x.parentRate = expectedRate(x.evidence) * x.calibration.errors; x.parentMu = x.calibration.centre;
    });
    var hyper = J.hyperFor(items, prior || WORD_PRIOR);
    var judgeFully = function (x) { return J.judge(x.evidence, x.parentRate, x.parentMu, hyper, cfg); };
    items.forEach(function (x) {
      var e = x.evidence, r = e.count >= cfg.minN ? judgeFully(x) : estimatesOnly(x, hyper, cfg);
      r.key = x.key; r.n = e.count; r.errors = e.errors; r.latN = e.latencyCount; r.typed = typedAsCalibrated(state.words[x.key], x.calibration);
      r.stage = state.words[x.key].stage;
      out[x.key] = r;
    });
    J.replicate(out, function (k) { return daysWorse(state, state.words[k]); }, cfg);
    J.keepFdrSets(out);
    J.labelStates(out);
    var get = function (k) { return Object.prototype.hasOwnProperty.call(out, k) ? out[k] : undefined; };
    return { all: out, get: get, hyper: hyper,
      // A word's judgement with its probabilities, worked out on demand for
      // a word typed too little to be judged.
      figures: function (k) { var r = get(k); return r && r.insufficient ? Object.assign(judgeFully(byKey[k]), r) : r; },
      forStages: function (k) { return stagesView(state.words[k], byKey[k], hyper, cfg); } };
  }
  // A word typed fewer than minN times is not judged, so only its estimates
  // are worked out, not the probabilities of a deficit (the costly part).
  function estimatesOnly(x, hyper, cfg) {
    var r = FT.judgement.items.judge(x.evidence, x.parentRate, x.parentMu, hyper, cfg, true);
    return Object.assign(r, { parentMu: x.parentMu, latRel: Math.exp(r.mu - x.parentMu), insufficient: true, weak: false, hesitant: false });
  }

  // A word's typing as typed, not weighted: { n, errors, expected }, the
  // errors expected as calibrated (calibration).
  function typedAsCalibrated(word, calibration) {
    var sum = tallies(word).reduce(function (a, t) { return plus(a, t); }, emptyTally(0));
    return { n: sum.n, errors: sum.errors, expected: sum.expected * calibration.errors };
  }

  // What the training stages read of a word (FT.stages), as of a sequence
  // (FT.judgement): the probabilities of a deficit of at least half the
  // margin that flags it, on all its typing and on its recent typing (null
  // without enough of it), each against its own prediction, calibrated.
  function stagesView(word, item, hyper, cfg) {
    var recent = recentTyping(word, cfg);
    var deficits = function (e) {
      return FT.judgement.items.halfMarginDeficits(e, expectedRate(e) * item.calibration.errors, item.calibration.centre, hyper, cfg, true);
    };
    return { all: deficits(item.evidence), recent: recent && deficits(asEvidence(recent)) };
  }
  // A word's recent typing, as a sequence's (FT.evidence.recentTyping): its
  // latest days, pooled, from the newest back until they hold at least
  // cfg.recentN occurrences on at least cfg.recentDays days; null until it
  // has typed that much in the days kept apart.
  function recentTyping(word, cfg) {
    var sum = emptyTally(0);
    for (var i = word.days.length - 1, days = 1; i >= 0; i--, days++) {
      sum = plus(sum, word.days[i]);
      if (days >= cfg.recentDays && sum.n >= cfg.recentN) return sum;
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
  // waiting: the sequences waiting their turn (FT.effect.waitingSequences);
  // a word holding one is held back (heldBack).
  function trainingTargets(state, evaluation, day, waiting) {
    return inTraining(state, evaluation, day).filter(function (t) { return !waitingInside(t.key, waiting).length; });
  }
  // The words in training held back on `day` (user decision): practising a
  // word practises the sequences inside it, so while one of them waits its
  // turn on the effect measure's waiting list (FT.effect) the word gets no
  // practice, lest it blur that comparison; it is still judged. [{ key,
  // stage, waitsFor: the sequences it waits for }], in the order they would
  // train in.
  function heldBack(state, evaluation, day, waiting) {
    return inTraining(state, evaluation, day)
      .map(function (t) { return { key: t.key, stage: t.stage, waitsFor: waitingInside(t.key, waiting) }; })
      .filter(function (w) { return w.waitsFor.length; });
  }
  function inTraining(state, evaluation, day) {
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
  // Whether practising a word practises a sequence: one of HOLDING_LENGTH
  // characters or more inside it, with the space before and after it (user
  // decision: a single letter comes up in all typing, so practising a word
  // adds little to it).
  var HOLDING_LENGTH = 2;
  function practises(key, sequence) {
    return Array.from(sequence).length >= HOLDING_LENGTH && (' ' + key + ' ').indexOf(sequence) >= 0;
  }
  function waitingInside(key, waiting) {
    return (waiting || []).filter(function (s) { return practises(key, s.key); });
  }
  // The words one exercise trains (design choice): WORDS_PER_EXERCISE, a due
  // check keeping one place of its own and filling those the words in
  // training leave; the others chosen by kind, as the sequences'
  // (FT.stages.byKind).
  var WORDS_PER_EXERCISE = 3;
  function forExercise(targets) {
    var checks = targets.filter(function (t) { return t.due; }), training = targets.filter(function (t) { return !t.due; });
    var chosen = checks.slice(0, checks.length && Math.max(1, WORDS_PER_EXERCISE - training.length));
    chosen = chosen.concat(FT.stages.byKind(training, WORDS_PER_EXERCISE - chosen.length));
    return targets.filter(function (t) { return chosen.indexOf(t) >= 0; });
  }
  // Stored form (design choice): each tally as an array in DAY_FIELDS'
  // order, its sums to 9 significant digits, far below any decision
  // threshold, then its verdict, once settled, as one number (errors + 2 x
  // time).
  function sig9(x) { return x === 0 ? 0 : +x.toPrecision(9); }
  function packTally(t) {
    var fields = DAY_FIELDS.map(function (f, i) { return i >= 2 ? sig9(t[f]) : t[f]; });
    if (t.worse) fields.push(t.worse[0] + 2 * t.worse[1]);
    return fields;
  }
  function unpackTally(fields) {
    var t = {};
    DAY_FIELDS.forEach(function (f, i) { t[f] = fields[i]; });
    if (fields.length > DAY_FIELDS.length) { var v = fields[DAY_FIELDS.length]; t.worse = [v % 2, v >> 1]; }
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
    return { words: words, lastDay: state.lastDay, pooled: packTally(state.pooled) };
  }
  function unpack(stored) {
    if (!stored) return emptyState();
    var state = { words: {}, lastDay: stored.lastDay, pooled: unpackTally(stored.pooled) };
    Object.keys(stored.words).forEach(function (k) {
      var w = stored.words[k];
      state.words[k] = { days: w.d.map(unpackTally), old: w.o ? unpackTally(w.o) : null, worse: w.w || [0, 0], session: w.s, stage: w.g || null };
    });
    return state;
  }

  // Why a word is judged as it is (the Sequences page), in the shape of a
  // sequence's explanation (FT.judgement.explain), or null for a word never
  // judged: its typing as typed (typed), what its letters predict, the
  // probabilities and the days it did worse.
  function explain(state, cfg, evaluation, key) {
    var c = evaluation.figures(key);
    if (!c) return null;
    var word = state.words[key], pending = c.unconfirmed || { errors: null, time: null };
    return {
      kind: 'word', key: key, state: c.state, stage: word.stage, n: c.n, typed: c.typed,
      errorRate: c.errorRate, parentErrorRate: c.parentErrorRate, pWorse: c.pWorse, pWorseMatters: c.pWorseMatters,
      latency: { n: c.latN, relative: c.latRel, pSlower: c.pSlower, pSlowerMatters: c.pSlowerMatters },
      flagged: { errors: !!c.weak, time: !!c.hesitant }, unconfirmed: pending, outsideFdrSet: pending.errors === 'set' || pending.time === 'set',
      errorDays: c.errDays, latencyDays: c.latDays, minDays: cfg.minDays, minDayN: MIN_DAY_N,
    };
  }

  // The words' learner, kept in the profile beside the sequence model
  // (FT.model, whose settings it shares: cfg). Its judgement changes only
  // with the day asked about, new evidence or new stages, so it is computed
  // once per (day, ingest or session ended), as the sequences' is.
  function create(stored, cfg) {
    var st = unpack(stored), changes = 0, cached = null;
    function evaluated(day) {
      if (!cached || cached.day !== day || cached.changes !== changes) cached = { day: day, changes: changes, evaluation: evaluate(st, cfg, day) };
      return cached.evaluation;
    }
    return {
      // An exercise's typing, each word against what model (FT.model)
      // predicted before it; meta: { day, session, counted }.
      ingest: function (records, meta, model) {
        changes++;
        ingest(st, records, meta, cfg, predictor(model.evaluate({ day: meta.day }), { minN: cfg.minN, rawCount: model.rawCount }));
      },
      evaluate: evaluated,
      // The stages after a session, which the judgement then carries.
      endSession: function (meta) {
        var stageChanges = endSession(st, evaluated(meta.day), meta, cfg);
        changes++;
        return stageChanges;
      },
      // waiting: the sequences waiting their turn (FT.effect.waitingSequences).
      trainingTargets: function (day, waiting) { return trainingTargets(st, evaluated(day), day, waiting); },
      heldBack: function (day, waiting) { return heldBack(st, evaluated(day), day, waiting); },
      toJSON: function () { return pack(st); },
      state: function () { return st; },
    };
  }

  FT.words = { create: create, keyOf: keyOf, fold: fold, occurrences: occurrences, predictor: predictor, cost: cost,
    emptyState: emptyState, ingest: ingest, evaluate: evaluate, explain: explain, endSession: endSession, trainingTargets: trainingTargets, heldBack: heldBack, practises: practises, forExercise: forExercise,
    pack: pack, unpack: unpack };
})(globalThis.FT);
