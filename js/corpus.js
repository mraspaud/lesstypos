// Vocabulary corpus: ranked word list, context -> carrier words, n-gram frequency.
// Contexts are matched against ' ' + word + ' ', so leading/trailing spaces
// express word-initial / word-final contexts.
(function (FT) {
  'use strict';

  // lang: the language of the list, if it has one.
  function fromList(words, zipf, lang) {
    var rank = new Map();
    words.forEach(function (w, i) { if (!rank.has(w)) rank.set(w, i); });
    var padded = words.map(function (w) { return ' ' + w + ' '; });
    var cache = new Map();
    function containing(key) {
      if (cache.has(key)) return cache.get(key);
      var out = [];
      for (var i = 0; i < padded.length; i++) if (padded[i].indexOf(key) >= 0) out.push(i);
      cache.set(key, out);
      return out;
    }
    // Frequency per million words: from the Zipf scale (log10 per billion,
    // van Heuven et al. 2014) when the list has it; design choice otherwise:
    // a Zipf-like law on the rank, 1e6 / (rank + 10).
    function perMillion(i) { return zipf ? Math.pow(10, zipf[i] - 3) : 1e6 / (i + 10); }
    function occurrences(s, key) {
      var n = 0, at = s.indexOf(key);
      while (at >= 0) { n++; at = s.indexOf(key, at + 1); }
      return n;
    }
    // Inner space splits a context into the end of one word and the start of the next.
    function split(key) {
      for (var i = 1; i < key.length - 1; i++) if (key[i] === ' ') return [key.slice(0, i) + ' ', ' ' + key.slice(i + 1)];
      return null;
    }
    // Whether some words carry a context, as the generator's carrier words
    // (FT.generator) do: words holding it, or across a word boundary, a word
    // ending as it starts and a word starting as it ends.
    function hasCarriers(key) {
      return (split(key) || [key]).every(function (part) { return containing(part).length > 0; });
    }
    var fcache = new Map();
    // Per million words. Design choice: a context across a word boundary is
    // as frequent as its two halves would be if neighbouring words were
    // independent (the product of the end of one word and the start of the next).
    function freq(key) {
      if (fcache.has(key)) return fcache.get(key);
      var sp = split(key), f = 0;
      if (sp) f = freq(sp[0]) * freq(sp[1]) / 1e6;
      else containing(key).forEach(function (i) { f += perMillion(i) * occurrences(padded[i], key); });
      fcache.set(key, f);
      return f;
    }
    // Minimal pairs for a slip, `typed` where `intended` was due: the words
    // holding `intended` that become another word when one occurrence of it
    // is replaced by `typed` (the same position, the same neighbours), both
    // among the `ranks` most common words. Each: { word, partner, rank (the
    // rarer of the two) }, the most common first.
    function minimalPairs(intended, typed, ranks) {
      var limit = Math.min(ranks, words.length), out = [];
      for (var i = 0; i < limit; i++) {
        var w = words[i];
        for (var at = w.indexOf(intended); at >= 0; at = w.indexOf(intended, at + 1)) {
          var partner = w.slice(0, at) + typed + w.slice(at + intended.length), r = rank.has(partner) ? rank.get(partner) : -1;
          if (r >= 0 && r < limit) out.push({ word: w, partner: partner, rank: Math.max(i, r) });
        }
      }
      return out.sort(function (a, b) { return a.rank - b.rank; });
    }
    return {
      words: words, zipf: zipf || null, size: words.length, lang: lang || null,
      rankOf: function (w) { return rank.has(w) ? rank.get(w) : -1; },
      containing: containing, split: split, hasCarriers: hasCarriers, freq: freq, minimalPairs: minimalPairs,
      freqWeight: function (key) { return 1 + Math.log10(1 + freq(key)); },
    };
  }

  var loaded = {};
  function get(lang) {
    if (loaded[lang]) return loaded[lang];
    var d = FT.data && FT.data[lang];
    if (!d) throw new Error('No word list for language: ' + lang);
    return (loaded[lang] = fromList(d.words.split(' '), d.zipf, lang));
  }

  // Design choice: the words the trainer chooses for targeted practice
  // (contrast words, FT.contrast; carriers, FT.generator) come from near the
  // vocabulary frontier, the ranks below NEAR_FRONTIER times it and at least
  // the NEAR_LEAST most common, so an exercise's difficulty comes from the
  // trained movement rather than from rare words; the reach widens only as
  // far as `least` of the candidates need (ranks: theirs, ascending), so
  // there are enough to vary. Returns the rank limit (exclusive), Infinity
  // when there are fewer candidates than that.
  var NEAR_FRONTIER = 1.2, NEAR_LEAST = 600;
  function reachNear(frontier, ranks, least) {
    if (ranks.length < least) return Infinity;
    return Math.max(NEAR_FRONTIER * frontier, NEAR_LEAST, ranks[least - 1] + 1);
  }

  FT.corpus = { fromList: fromList, get: get, reachNear: reachNear };
})(globalThis.FT);
