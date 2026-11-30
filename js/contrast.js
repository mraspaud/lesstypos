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
  // Design choices: contrast words come from the RANKS most common words, the
  // reach of a target's carriers at a small vocabulary (FT.generator); beyond
  // it, more names and abbreviations creep in (chad, walt, til). Fewer than
  // MIN_PAIRS minimal pairs are too few to vary, and each context of a slip
  // brings its PER_CONTEXT most common words.
  var RANKS = 3000, MIN_PAIRS = 3, PER_CONTEXT = 5;
  // Design choices: no contrast between names, nor two spellings of one word.
  // The word list drops the words dictionaries know only with a capital
  // (tools/make_wordlist.py), so these names and tokens among the minimal
  // pairs of its 3,000 most common words remain; and British and American
  // spellings (realise/realize, defence/defense) are one word.
  var NOT_WORDS = ['ben', 'dan', 'dont', 'harry', 'hong', 'joe', 'kim', 'kong', 'lee', 'mary', 'mike', 'miller', 'sam', 'san', 'tom', 'tony', 'wales', 'york'];
  var SPELLINGS = [/i[sz](e|es|ed|ing|ation|ations)$/, /y[sz](e|es|ed|ing)$/, /en[sc]e(s|d)?$/];
  function contrasts(p) {
    var spellings = SPELLINGS.some(function (re) { return re.test(p.word) && re.test(p.partner); });
    return !spellings && NOT_WORDS.indexOf(p.word) < 0 && NOT_WORDS.indexOf(p.partner) < 0;
  }

  // pair: a confirmed pair ({ expected, actual, examples }, FT.subs).
  // Returns { intended, typed, words: [{ word, partners (the words it
  // differs from only at the slip), rank }] }.
  function wordsFor(corpus, pair) {
    var intended = pair.expected.toLowerCase(), typed = pair.actual.toLowerCase();
    var words = [], byWord = {};
    function add(word) {
      if (!byWord[word]) words.push(byWord[word] = { word: word, partners: [], rank: corpus.rankOf(word) });
      return byWord[word];
    }
    var minimal = corpus.minimalPairs(intended, typed, RANKS).filter(contrasts);
    minimal.forEach(function (p) {
      add(p.word).partners.push(p.partner);
      add(p.partner).partners.push(p.word);
    });
    if (minimal.length < MIN_PAIRS) inSlipContexts(corpus, pair.examples || []).forEach(add);
    return { intended: intended, typed: typed, words: words };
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

  FT.contrast = { wordsFor: wordsFor, RANKS: RANKS };
})(globalThis.FT);
