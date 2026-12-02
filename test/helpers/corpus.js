'use strict';
// A word list with chosen words at chosen ranks, the other places held by
// filler words, shared by the tests of how far from the vocabulary frontier
// the trainer's chosen words come (FT.generator, FT.contrast).

// Filler words, made of the letters q x y z j v only ('qq', 'qx', …), so the
// placed words must not use them: then no filler holds a placed word's
// sequence or forms a minimal pair with it.
const FILLER_LETTERS = 'qxyzjv';
function filler(i) {
  let s = 'q';
  do { s += FILLER_LETTERS[i % FILLER_LETTERS.length]; i = Math.floor(i / FILLER_LETTERS.length); } while (i > 0);
  return s;
}

// placed: { rank: word }; size: the length of the list.
function wordsAtRanks(placed, size) {
  return Array.from({ length: size }, (_, rank) => placed[rank] || filler(rank));
}

// The given words at consecutive ranks from `from`.
function from(rank, words) {
  return Object.fromEntries(words.map((w, k) => [rank + k, w]));
}

module.exports = { wordsAtRanks, from };
