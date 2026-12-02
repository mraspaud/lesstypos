// Contrast words for a confirmed slip pair (FT.subs: x typed where y was
// due), inside targeted practice: minimal pairs from the corpus, the words
// holding y that become another common word with x in its place (the same
// position, the same neighbours: ten/den, line/nine). Both members are
// practised, so typing the x-word right counts too. With fewer than
// MIN_PAIRS of them, the common words holding y in the contexts the slips
// were made in (their stored examples) fill in.
// Design choice: contrast (minimal-pair) training is plausible but untested
// in typing; it is our own synthesis.
(function (FT) {
  'use strict';
  // Design choices: contrast words come from near the vocabulary's frontier
  // (FT.corpus.reachNear), so they are mostly words the typist practises,
  // the reach widening only as far as MIN_PAIRS minimal pairs need, and
  // never beyond the RANKS most common words: beyond them, more names and
  // abbreviations creep in (chad, walt, til). Fewer than MIN_PAIRS minimal
  // pairs are too few to vary, and each context of a slip brings its
  // PER_CONTEXT most common words.
  var RANKS = 3000, MIN_PAIRS = 10, PER_CONTEXT = 5;
  // Design choices: no contrast between names, abbreviations, apostrophe
  // forms or sensitive words (the reviewed list of the corpus's language,
  // data/<lang>.contrast-exclusions.js, and every word with an apostrophe),
  // nor between two spellings of one word: British and American spellings
  // (realise/realize, defence/defense) are one word. They differ only
  // between s and z or s and c.
  var SPELLINGS = [/i[sz](e|es|ed|ing|ation|ations)$/, /y[sz](e|es|ed|ing)$/, /en[sc]e(s|d)?$/], SPELLING_LETTERS = ['sz', 'cs'];
  function twoSpellings(p, intended, typed) {
    return SPELLING_LETTERS.indexOf([intended, typed].sort().join('')) >= 0 && SPELLINGS.some(function (re) { return re.test(p.word) && re.test(p.partner); });
  }
  function excludedIn(lang) {
    var lists = ((FT.data && FT.data.contrastExclusions) || {})[lang] || {}, excluded = {};
    Object.keys(lists).forEach(function (kind) { lists[kind].forEach(function (w) { excluded[w] = true; }); });
    return function (word) { return word.indexOf("'") >= 0 || !!excluded[word]; };
  }

  // A slip pair as its contrast words train it: in lowercase, as the corpus
  // is, so T typed as D and t typed as d (two pairs in FT.subs) are one.
  function fold(pair) { return { intended: pair.expected.toLowerCase(), typed: pair.actual.toLowerCase() }; }
  // The contrast pairs of the confirmed slip pairs (FT.subs) in training:
  // one per folded pair, with the examples of all its variants in typing
  // that confirms (their evidence), and none
  // while any variant waits its turn (waits(pair), FT.effect), so the
  // waiting list stays a control. Returns [{ expected, actual, examples }].
  function inTraining(confirmed, waits) {
    var folded = {}, keys = [];
    confirmed.forEach(function (r) {
      var f = fold(r), key = f.intended + '\u0000' + f.typed;
      if (!folded[key]) { keys.push(key); folded[key] = { expected: f.intended, actual: f.typed, examples: [], waits: false }; }
      folded[key].examples = folded[key].examples.concat(r.evidence.examples);
      folded[key].waits = folded[key].waits || waits(r);
    });
    return keys.map(function (k) { return folded[k]; }).filter(function (p) { return !p.waits; })
      .map(function (p) { return { expected: p.expected, actual: p.actual, examples: p.examples }; });
  }

  // pair: a confirmed pair ({ expected, actual, examples }, FT.subs);
  // opts.frontier: the vocabulary's (FT.difficulty), if known (otherwise
  // the reach is RANKS). Returns { intended, typed, words: [{ word,
  // partners (the words it differs from only at the slip), rank }] }.
  function wordsFor(corpus, pair, opts) {
    var folded = fold(pair), intended = folded.intended, typed = folded.typed;
    var words = [], byWord = {};
    function add(word) {
      if (!byWord[word]) words.push(byWord[word] = { word: word, partners: [], rank: corpus.rankOf(word) });
      return byWord[word];
    }
    var excluded = excludedIn(corpus.lang);
    var minimal = nearFrontier(corpus.minimalPairs(intended, typed, RANKS).filter(function (p) {
      return !excluded(p.word) && !excluded(p.partner) && !twoSpellings(p, intended, typed);
    }), opts && opts.frontier);
    minimal.forEach(function (p) {
      add(p.word).partners.push(p.partner);
      add(p.partner).partners.push(p.word);
    });
    if (minimal.length < MIN_PAIRS) inSlipContexts(corpus, pair.examples || []).filter(function (w) { return !excluded(w); }).forEach(add);
    return { intended: intended, typed: typed, words: words };
  }

  // The minimal pairs (the most common first) within the reach of the
  // frontier, if it is known.
  function nearFrontier(pairs, frontier) {
    if (!frontier) return pairs;
    var reach = FT.corpus.reachNear(frontier, pairs.map(function (p) { return p.rank; }), MIN_PAIRS);
    return pairs.filter(function (p) { return p.rank < reach; });
  }

  // The common words holding y with the neighbours it had where it slipped,
  // the most common first. A context is the letter before y and the one
  // after it, a space at either end of the word (FT.corpus's contexts).
  function inSlipContexts(corpus, examples) {
    var found = {};
    examples.forEach(function (ex) {
      corpus.containing(neighbours(ex.context.toLowerCase())).filter(function (i) { return i < RANKS; }).slice(0, PER_CONTEXT)
        .forEach(function (i) { found[i] = true; });
    });
    return Object.keys(found).map(Number).sort(function (a, b) { return a - b; }).map(function (i) { return corpus.words[i]; });
  }
  // A slip's context ('ab[t]en', FT.subs) as y with its neighbours ('bte'):
  // nothing before the bracket is the start of the word.
  function neighbours(context) {
    var open = context.indexOf('['), close = context.indexOf(']');
    var before = open > 0 ? context[open - 1] : ' ', after = context[close + 1] || ' ';
    return (before + context.slice(open + 1, close) + after).replace(/\s/g, ' ');
  }

  FT.contrast = { fold: fold, inTraining: inTraining, wordsFor: wordsFor, RANKS: RANKS, MIN_PAIRS: MIN_PAIRS };
})(globalThis.FT);
