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

  FT.words = { MIN_LETTERS: MIN_LETTERS, keyOf: keyOf, occurrences: occurrences };
})(globalThis.FT);
