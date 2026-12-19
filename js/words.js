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

  FT.words = { MIN_LETTERS: MIN_LETTERS, keyOf: keyOf, occurrences: occurrences, predictor: predictor, cost: cost };
})(globalThis.FT);
