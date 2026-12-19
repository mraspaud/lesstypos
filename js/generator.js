// Word generator.
// Each slot is one of:
//   random      ~20%: unbiased sample from the difficulty distribution, drawn
//                     from its own RNG stream so targeting never changes it;
//   target      ~30%: a carrier word (or word pair) for a context in training;
//   maintenance ~10%: a carrier for a due consolidation/retention review;
//   frontier    rest: difficulty distribution with recency avoidance.
// Difficulty distribution (design choice): 90% uniform over ranks [0, R),
// 10% look-ahead over [R, 1.5R), R = continuous frontier rank.
// Contrast words for confirmed slip pairs (FT.contrast) take a share of the
// target slots: interleaved with the other targets and ordinary words, never
// in a predictable x/y alternation, as interleaved practice beats blocked
// practice for telling items apart (contextual interference: Shea & Morgan
// 1979; interleaving: Kornell & Bjork 2008). Contrast training itself is
// plausible but untested in typing (design choice).
// Errors before slowness (user decision): when sequences with more errors
// and others are trained together, the ones with more errors get
// ERRORS_OF_TARGETS of the sequences' target words (design choice: two
// thirds; contrast words keep their own share), as far as interleaving
// allows: a single one gets every other target word.
(function (FT) {
  'use strict';
  // The random share is a product decision; the target and maintenance
  // shares are design choices.
  var DEFAULT_SHARES = { random: 0.2, target: 0.3, maintenance: 0.1 };
  // Design choices: the difficulty distribution (see above), how many recent
  // words a frontier word avoids and how hard it tries, how many carriers of
  // a context are remembered so the next is another, and how many carriers
  // the reach near the frontier (FT.corpus.reachNear) widens to hold: twice
  // as many, so each pick has as many fresh carriers to choose from as are
  // remembered and they come in no fixed order. The exercise chooses the
  // targets (FT.stages.forExercise).
  var IN_RANGE = 0.9, LOOK_AHEAD = 0.5;
  var RECENT_WORDS = 30, FRONTIER_TRIES = 8;
  var CARRIERS_REMEMBERED = 4, MIN_CARRIERS = 2 * CARRIERS_REMEMBERED;
  // Design choices: the share of target slots that go to contrast words when
  // there are sequences to train too, how many words before a contrast word
  // may hold neither it nor its partners, and how often one word may come
  // as a contrast word in an exercise: up to its n-th word, max(MIN_REPEATS,
  // ceil(n / WORDS_PER_REPEAT)) times, so a pair with few minimal pairs
  // near the frontier (FT.contrast) repeats its words in a longer exercise
  // rather than reaching for rarer ones.
  var CONTRAST_OF_TARGETS = 1 / 3, CONTRAST_SPACING = 10;
  var CONTRAST_REPEATS = { MIN_REPEATS: 3, WORDS_PER_REPEAT: 100 };
  function contrastRepeats(n) { return Math.max(CONTRAST_REPEATS.MIN_REPEATS, Math.ceil(n / CONTRAST_REPEATS.WORDS_PER_REPEAT)); }
  var ERRORS_OF_TARGETS = 2 / 3;
  // Words you stumble on (FT.words), trained as words of their own (design
  // choices): with other targets, a word takes WORD_OF_TARGETS of the target
  // places, each word at most WORD_REPEATS times an exercise (a pinned one,
  // chosen by the user, as often as the places allow), never within
  // WORD_SPACING words of itself, so always among other words.
  var WORD_OF_TARGETS = 1 / 4, WORD_REPEATS = 3, WORD_SPACING = 3;
  // The sources whose words are not chosen for a training target.
  var UNBIASED = ['random', 'frontier'];

  function create(opts) {
    var corpus = opts.corpus;
    var seed = opts.seed || 1;
    var slotRng = FT.rng(seed), randRng = FT.rng(seed * 7919 + 1), pickRng = FT.rng(seed * 104729 + 3);
    var shares = Object.assign({}, DEFAULT_SHARES, opts.shares);
    var recent = [], recentUnchosen = [], wordsMade = 0;
    var carriers = {};

    function rankSample(rng, R) {
      var max = corpus.size;
      var r = rng() < IN_RANGE ? rng() * R : R + rng() * LOOK_AHEAD * R;
      return Math.min(Math.floor(r), max - 1);
    }
    function last() { return recent.length ? recent[recent.length - 1] : null; }
    function remember(w, source) {
      keepRecent(recent, w);
      if (UNBIASED.indexOf(source) >= 0) keepRecent(recentUnchosen, w);
    }
    function keepRecent(list, w) { list.push(w); if (list.length > RECENT_WORDS) list.shift(); }

    // Repeats are avoided against the previous random word only, so targeting
    // never changes the random sample (product decision). Design choice: a
    // random word may therefore repeat the word just before it from another
    // source (about 1 in 1,250 words); choosing by that word would make the
    // sample depend on targeting again.
    var lastRandom = null;
    function randomWord(R) {
      var a = corpus.words[rankSample(randRng, R)];
      var b = corpus.words[rankSample(randRng, R)];
      lastRandom = a === lastRandom ? b : a;
      return lastRandom;
    }
    // A frontier word avoids the recent random and frontier words only: the
    // words chosen for targets hold the trained sequences, so avoiding them
    // too would leave those sequences out of the words that measure training
    // (FT.effect) and difficulty. Design choice: it never repeats the word
    // just before it, whatever its source.
    function frontierWord(R) {
      var w;
      for (var i = 0; i < FRONTIER_TRIES; i++) {
        w = corpus.words[rankSample(pickRng, R)];
        if (recentUnchosen.indexOf(w) < 0) break;
      }
      if (w === last()) w = corpus.words[rankSample(pickRng, R)];
      return w;
    }
    // One of the candidates, weighted 1/sqrt(rank + 1) so common words come
    // more often (design choice).
    function byRank(cands, rankOf) {
      var total = 0, ws = cands.map(function (c) { var x = 1 / Math.sqrt(rankOf(c) + 1); total += x; return x; });
      var r = pickRng() * total;
      for (var j = 0; j < cands.length; j++) { r -= ws[j]; if (r <= 0) break; }
      return cands[Math.min(j, cands.length - 1)];
    }
    // A carrier word for a context: among the words containing it (idxs:
    // their ranks, ascending), near the frontier and not used for it lately,
    // by rank. With fewer than MIN_CARRIERS in the whole list there is no
    // variety to keep, and taking turns would bring the rarest as often as
    // the most common, so they come by rank alone.
    function pickCarrier(key, idxs, R) {
      var reach = FT.corpus.reachNear(R, idxs, MIN_CARRIERS);
      var used = carriers[key] || (carriers[key] = []);
      var near = idxs.filter(function (i) { return i < reach && corpus.words[i] !== last(); });
      var cands = reach === Infinity ? near : notUsedLately(near, used);
      if (!cands.length) return null;
      var w = corpus.words[byRank(cands, function (i) { return i; })];
      used.push(w); if (used.length > CARRIERS_REMEMBERED) used.shift();
      return w;
    }
    // The carriers (ranks) not among the words used lately; with
    // MIN_CARRIERS in reach, there are always some.
    function notUsedLately(cands, used) {
      return cands.filter(function (i) { return used.indexOf(corpus.words[i]) < 0; });
    }
    // With several targets, the one used for the previous target word is
    // skipped, so sequences are interleaved rather than practised in runs
    // (contextual interference: Shea & Morgan 1979). For the training targets
    // (kinds: their running count), the kind behind its share comes first
    // (errors before slowness), the other when interleaving leaves none of
    // it; then a priority-weighted choice.
    var lastTarget = null, trainingKinds = { errors: 0, all: 0 };
    function chooseTarget(list, kinds) {
      var pool = list.length > 1 ? list.filter(function (t) { return t.key !== lastTarget; }) : list;
      if (kinds) pool = ofKindBehind(pool, kinds);
      var total = 0;
      pool.forEach(function (t) { total += t.priority; });
      var r = pickRng() * total, pick = pool[pool.length - 1];
      for (var i = 0; i < pool.length; i++) { r -= pool[i].priority; if (r <= 0) { pick = pool[i]; break; } }
      lastTarget = pick.key;
      if (kinds) { kinds.all++; if (pick.errors) kinds.errors++; }
      return pick;
    }
    // The targets with more errors while they have fewer than
    // ERRORS_OF_TARGETS of the target words, the others otherwise, when the
    // pool holds both.
    function ofKindBehind(pool, kinds) {
      var errors = pool.filter(function (t) { return t.errors; }), others = pool.filter(function (t) { return !t.errors; });
      if (!errors.length || !others.length) return pool;
      return kinds.errors < ERRORS_OF_TARGETS * (kinds.all + 1) ? errors : others;
    }
    // Words for one target context (one word, or a pair across a word boundary).
    function carrierFor(t, R) {
      var sp = corpus.split(t.key);
      if (sp) {
        var a = pickCarrier(t.key + '|L', corpus.containing(sp[0]), R);
        if (!a) return null;
        recent.push(a);
        var b = pickCarrier(t.key + '|R', corpus.containing(sp[1]), R);
        recent.pop();
        return b ? [a, b] : null;
      }
      var w = pickCarrier(t.key, corpus.containing(t.key), R);
      return w ? [w] : null;
    }
    // A contrast word for one of the pairs, chosen at random (no turn-taking
    // to predict), each pair as often as it has words (FT.contrast): a word
    // of the pair's that came fewer times than the exercise allows at its
    // n-th word (contrastRepeats), with neither it nor a partner of it among
    // the last CONTRAST_SPACING words, by rank.
    var contrastTimes = {};
    function contrastWord(sets, n) {
      var set = bySize(sets), near = recent.slice(-CONTRAST_SPACING), allowed = contrastRepeats(n);
      var cands = set.words.filter(function (c) {
        return (contrastTimes[c.word] || 0) < allowed && near.indexOf(c.word) < 0 && c.partners.every(function (p) { return near.indexOf(p) < 0; });
      });
      if (!cands.length) return null;
      var word = byRank(cands, function (c) { return c.rank; }).word;
      contrastTimes[word] = (contrastTimes[word] || 0) + 1;
      return { word: word, contrast: { intended: set.intended, typed: set.typed } };
    }
    function bySize(sets) {
      var total = 0;
      sets.forEach(function (s) { total += s.words.length; });
      var r = pickRng() * total;
      for (var i = 0; i < sets.length - 1; i++) { r -= sets[i].words.length; if (r < 0) break; }
      return sets[i];
    }

    // A word to train in a target place, or null: among the words not yet
    // given as often as allowed nor among the last WORD_SPACING words, by
    // priority. shared: other targets want the place too, so a word takes
    // it only WORD_OF_TARGETS of the time.
    var wordTimes = {};
    function wordTarget(list, shared) {
      if (shared && pickRng() >= WORD_OF_TARGETS) return null;
      var near = recent.slice(-WORD_SPACING);
      var pool = list.filter(function (t) { return (t.pinned || (wordTimes[t.key] || 0) < WORD_REPEATS) && near.indexOf(t.key) < 0; });
      if (!pool.length) return null;
      var pick = byPriority(pool);
      wordTimes[pick.key] = (wordTimes[pick.key] || 0) + 1;
      return pick;
    }
    function byPriority(pool) {
      var total = 0;
      pool.forEach(function (t) { total += t.priority; });
      var r = pickRng() * total;
      for (var i = 0; i < pool.length - 1; i++) { r -= pool[i].priority; if (r <= 0) break; }
      return pool[i];
    }

    function next(n, ctx) {
      var R = Math.max(ctx.frontier || 200, 10);
      var targets = ctx.targets || [], wordTargets = ctx.words || [];
      var training = targets.filter(function (t) { return !t.due; });
      var maint = targets.filter(function (t) { return t.due; });
      var contrast = ctx.contrast || [];
      var out = [];
      while (out.length < n) {
        var r = slotRng();
        var source = 'frontier', words = null, tgt = null, chosen = null;
        if (r < shares.random) {
          source = 'random'; words = [randomWord(R)];
        } else if (r < shares.random + shares.target && (contrast.length || training.length || wordTargets.length)) {
          source = 'target';
          tgt = wordTargets.length ? wordTarget(wordTargets, contrast.length + training.length > 0) : null;
          if (tgt) { words = [tgt.key]; if (tgt.due) source = 'maintenance'; }
          if (!words && contrast.length && (!training.length || pickRng() < CONTRAST_OF_TARGETS)) { chosen = contrastWord(contrast, wordsMade + 1); words = chosen && [chosen.word]; }
          if (!words && training.length) { tgt = chooseTarget(training, trainingKinds); words = carrierFor(tgt, R); }
        } else if (r < shares.random + shares.target + shares.maintenance && maint.length) {
          tgt = chooseTarget(maint); words = carrierFor(tgt, R); source = 'maintenance';
        }
        if (!words) { source = 'frontier'; tgt = null; chosen = null; words = [frontierWord(R)]; }
        var randomAfter = randomWordsOwed(words.length - 1);
        for (var i = 0; i < words.length; i++) {
          var item = { word: words[i], source: source };
          if (tgt) item.target = tgt.key;
          if (chosen) item.contrast = chosen.contrast;
          emit(out, item);
        }
        for (; randomAfter > 0; randomAfter--) emit(out, { word: randomWord(R), source: 'random' });
      }
      return out;
    }
    // Adds a word to the exercise, counted and remembered.
    function emit(out, item) {
      out.push(item);
      wordsMade++;
      remember(item.word, item.source);
    }
    // Each slot draws once, but a pair across a word boundary fills two
    // words, which would leave the random sample below its share of the
    // words (about 20%, product decision). So each extra word draws again:
    // a draw within the random share owes a random word after the slot's
    // words (the pair stays together), and that word draws in turn, as
    // every word does, so an extra word brings random / (1 - random) random
    // words, the random share of the words they add. They come from the
    // random sample's own stream, so they are the same words, in order.
    function randomWordsOwed(extraWords) {
      var owed = 0;
      for (var k = 0; k < extraWords; k++) while (slotRng() < shares.random) owed++;
      return owed;
    }

    return { next: next };
  }

  FT.generator = { create: create, UNBIASED: UNBIASED, CONTRAST_OF_TARGETS: CONTRAST_OF_TARGETS, CONTRAST_SPACING: CONTRAST_SPACING };
})(globalThis.FT);
