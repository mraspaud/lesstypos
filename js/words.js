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
  // longest context with at least opts.minN timed keystrokes, as the fluency
  // index predicts (FT.model.timedContext), else the overall error rate and
  // the typical time (mu 0). Design choices: a context whose keystrokes are
  // over OWN_SHARE the word's own occurrences so far (ownCount, against
  // opts.rawCount(context), its keystrokes in all) would predict the word
  // from itself and hide its difficulty, so a shorter one predicts it; the
  // first letter is never predicted from the letter alone, which mixes word
  // starts with letters inside words (FT.timing's two populations), but at
  // the shortest from its context with the space before it, even when the
  // word makes it up.
  var OWN_SHARE = 0.25;
  function predictor(evaluation, opts) {
    var typical = { errorRate: evaluation.global.rate, mu: 0 };
    return function (record, ownCount) {
      var full = record.ctx + record.ch, shortest = Math.min(record.wordInitial ? 2 : 1, full.length), fallback = typical;
      for (var k = Math.min(FT.evidence.MAX_ORDER, full.length); k >= shortest; k--) {
        var c = evaluation.get(full.slice(-k));
        if (!c || c.latN < opts.minN) continue;
        if (ownCount <= OWN_SHARE * opts.rawCount(c.key)) return c;
        fallback = c;
      }
      return fallback;
    };
  }

  // An occurrence's cost against its prediction (predict: predictor's):
  // error, whether it holds a first-try error (1) or not (0), and
  // expectedError, the chance its keystrokes predict of one, as the model
  // treats keystrokes as independent: 1 - the product of their chances of
  // no error; and its clean keystrokes' log time ratios less their
  // contexts' (the session's scale cancels in the ratio), summed with
  // their squares. An occurrence is one trial, since the errors within one
  // word are not independent (design choice).
  function cost(letters, predict, ownCount) {
    var out = { error: 0, expectedError: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 }, noError = 1, errors = 0;
    letters.forEach(function (r) {
      var c = predict(r, ownCount);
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
  // occurrence-weighted mean), or null; session, [the last session it was
  // typed in, its occurrences there]; stage (FT.stages). Design choice:
  // 30 days apart, as such old typing weighs little (FT.evidence's recency).
  var KEPT_DAYS = 30;
  var DAY_FIELDS = ['day', 'n', 'errors', 'expected', 'latencyCount', 'latencySum', 'latencySquares'];
  function emptyState() { return { words: {}, lastDay: 0 }; }
  function emptyTally(day) { return { day: day, n: 0, errors: 0, expected: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 }; }
  function wordOf(state, key) {
    return state.words[key] || (state.words[key] = { days: [], old: null, session: null, stage: null });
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
      var word = wordOf(state, o.key);
      if (!(o.key in before)) before[o.key] = typedTimes(word);
      addToDay(word, day, cost(o.letters, predict, before[o.key]));
      word.session = word.session && word.session[0] === meta.session ? [meta.session, word.session[1] + 1] : [meta.session, 1];
    });
    state.lastDay = day;
  }
  function addToDay(word, day, c) {
    var latest = word.days[word.days.length - 1];
    if (!latest || latest.day < day) word.days.push(latest = emptyTally(day));
    addCost(latest, c);
    while (word.days.length > KEPT_DAYS) {
      var oldest = word.days.shift();
      word.old = word.old ? merged(word.old, oldest) : oldest;
    }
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
      if (w.old) stored.o = packTally(w.old);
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
      state.words[k] = { days: w.d.map(unpackTally), old: w.o ? unpackTally(w.o) : null, session: w.s, stage: w.g || null };
    });
    return state;
  }

  FT.words = { MIN_LETTERS: MIN_LETTERS, KEPT_DAYS: KEPT_DAYS, keyOf: keyOf, occurrences: occurrences, predictor: predictor, cost: cost,
    emptyState: emptyState, ingest: ingest, pack: pack, unpack: unpack };
})(globalThis.FT);
