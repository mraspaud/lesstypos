// The exercise types, in one table: what each is called and tells the typist,
// where its words come from, and which learners its typing feeds.
(function (FT) {
  'use strict';
  var BURST_ROUND_MS = 15000, BURST_REST_MS = 10000, BENCHMARK_TRIALS = 3, BENCHMARK_MINUTES = 1;
  // Benchmark: a fresh, unbiased sample of the most common words.
  var BENCHMARK_RANKS = 5000;
  var FAMILIAR_FLOOR = 60, FIRST_BATCH = 400;
  var FAMILIAR_SHARES = { random: 0.2, target: 0, maintenance: 0 };
  var TARGETED_SHARES = { random: 0.2, target: 0.5, maintenance: 0.15 };
  // Sequences chosen by the user replace the model's targets and get a larger
  // share of the text.
  var PINNED_SHARES = { random: 0.2, target: 0.5, maintenance: 0 };

  var percent = function (x) { return Math.round(x * 1000) / 10 + '%'; };

  // Builders. ctx: { corpus, frontier, nextSeed(), trainingTargets(),
  // contrastPairs() (the confirmed slip pairs in training, FT.subs),
  // wordTargets() (the words in training, FT.words) }; o: the request
  // ({ type, pinned (sequences), pinnedWord, text, batch }). Every exercise
  // gets its own stream of words.
  function generated(def) {
    return function (ctx, o) {
      var pinned = def.targets && ((o.pinned && o.pinned.length) || o.pinnedWord);
      var shares = def.shares, targets = [], contrast = [], words = [];
      if (pinned) {
        if (o.pinned) targets = FT.stages.forExercise(o.pinned.map(function (k) { return { key: k, priority: 1, stage: 'weak' }; }));
        if (o.pinnedWord) words = [{ key: o.pinnedWord, kind: 'word', priority: 1, stage: 'weak', pinned: true }];
        shares = PINNED_SHARES;
      } else if (def.targets) {
        targets = FT.stages.forExercise(ctx.trainingTargets());
      }
      if (def.contrast && !pinned) contrast = contrastSets(ctx);
      if (def.words && !pinned) words = FT.words.forExercise(ctx.wordTargets());
      var frontier = def.familiar ? Math.max(def.familiar * ctx.frontier, FAMILIAR_FLOOR) : ctx.frontier;
      var gen = FT.generator.create({ corpus: ctx.corpus, seed: ctx.nextSeed(), shares: shares });
      var request = { frontier: frontier, targets: targets, contrast: contrast, words: words };
      return { type: o.type, words: gen.next(FIRST_BATCH, request), more: function (n) { return gen.next(n, request); }, targets: targets, wordTargets: words,
        contrast: contrast.map(function (s) { return { intended: s.intended, typed: s.typed }; }),
        noTargets: !!def.reportsMissingTargets && !pinned && !targets.length && !contrast.length && !words.length };
    };
  }
  // The contrast words (FT.contrast) of each slip pair in training that has some.
  function contrastSets(ctx) {
    return ctx.contrastPairs().map(function (p) { return FT.contrast.wordsFor(ctx.corpus, p, { frontier: ctx.frontier }); })
      .filter(function (s) { return s.words.length; });
  }
  // The benchmark's words: drawn uniformly from the BENCHMARK_RANKS most
  // common, never the same word twice in a row. Returns take(n) -> words.
  function benchmarkSampler(corpus, rng) {
    var last = null;
    return function take(n) {
      var out = [];
      while (out.length < n) {
        var w = corpus.words[Math.floor(rng() * Math.min(BENCHMARK_RANKS, corpus.size))];
        if (w === last && corpus.size > 1) continue;
        out.push(w); last = w;
      }
      return out;
    };
  }
  function benchmark(ctx) {
    var sample = benchmarkSampler(ctx.corpus, FT.rng(ctx.nextSeed()));
    function take(n) { return sample(n).map(function (w) { return { word: w, source: 'benchmark' }; }); }
    return { type: 'benchmark', words: take(FIRST_BATCH), more: take, targets: [] };
  }
  // The next words of the current text, from its saved position, each
  // chapter's typed title (FT.books.typedTitles) first, as words marked as a
  // title.
  function prose(ctx, o) {
    var text = o.text, at = text.pos || 0, ends = {}, starts = {}, titles = FT.books.typedTitles(text);
    (text.breaks || []).forEach(function (i) { ends[i] = true; });
    (text.chapters || []).forEach(function (c) { starts[c.start] = true; });
    function proseItem(w, endsParagraph) {
      var item = { word: w, source: 'prose' };
      if (endsParagraph) item.sep = FT.session.PARAGRAPH;
      return item;
    }
    function titleItems(words) {
      return words.map(function (w, k) { var item = proseItem(w, k === words.length - 1); item.title = true; return item; });
    }
    function take(n) {
      var out = [], end = Math.min(at + n, text.words.length);
      for (; at < end; at++) {
        if (titles[at]) out.push.apply(out, titleItems(titles[at]));
        // design choice: a chapter's last word ends its paragraph, so its title starts a line
        out.push(proseItem(text.words[at], ends[at] || !!starts[at + 1]));
      }
      return out;
    }
    return { type: 'prose', words: take(o.batch || FIRST_BATCH), more: take, targets: [], text: { id: text.id, from: text.pos || 0 } };
  }

  // feeds: the learners an exercise's typing updates.
  //   sequences      the sequence model (and the session clock);
  //   substitutions  the substitution matrix;
  //   slipEvidence   the confirmation of slip pairs (not speed bursts: user decision);
  //   difficulty     the vocabulary frontier (relaxed practice only: product decision);
  //   burstTarget    the speed-burst pace target.
  // familiar: the frontier scale for familiar words (look-ahead stays below
  // the current frontier).
  var TYPES = {
    warmup: {
      name: 'Warm-up',
      build: generated({ familiar: 0.5, shares: FAMILIAR_SHARES }),
      feeds: { sequences: true, substitutions: true, slipEvidence: true },
      card: function () {
        return ['Familiar words at an easy, comfortable pace, to settle your hands. Do not push.',
          'It helps find the sequences to practise; only relaxed practice changes your vocabulary.'];
      },
    },
    relaxed: {
      name: 'Relaxed practice',
      build: generated({ targets: true }),
      feeds: { sequences: true, substitutions: true, slipEvidence: true, difficulty: true },
      card: function () {
        return ['Your normal, comfortable pace. Look ahead, keep an even rhythm, and do not push for speed.',
          'This exercise sets your vocabulary: it grows while its less common words have at most ' + FT.difficulty.TUNING.growAtMost + '\u00d7 the errors of your ' +
            FT.difficulty.EASIEST_RANKS + ' most common words (first try), or fewer than ' + percent(FT.difficulty.TUNING.fewErrors) + ' errors, and typing feels comfortable. It shrinks when they have more than ' +
            FT.difficulty.TUNING.shrinkAbove + '\u00d7. It never goes below the ' + FT.difficulty.TUNING.min + ' most common words.'];
      },
    },
    bursts: {
      name: 'Speed bursts',
      build: generated({ familiar: 0.6, shares: FAMILIAR_SHARES }),
      feeds: { substitutions: true, burstTarget: true },
      card: function () {
        return ['Sprint about ' + percent(FT.bursts.START_ABOVE - 1) + ' above your comfortable pace for ' + BURST_ROUND_MS / 1000 + ' seconds, then rest for ' + BURST_REST_MS / 1000 + '. Start each round when you are ready.',
          'A round counts when you reach the target (the mark on the bar) with at least ' + percent(FT.bursts.MIN_ACC) + ' accuracy; the target rises after a round that counts and eases after one that does not. Bursts never change your vocabulary or sequence statistics.'];
      },
    },
    prose: {
      name: 'Prose',
      build: prose,
      feeds: { sequences: true, substitutions: true, slipEvidence: true },
      card: function (settings) {
        var accents = !settings || settings.accents !== false;
        return ['Read and type a real text at your normal pace. Capitals and punctuation count; plain quotes' + (accents ? ', dashes and unaccented letters are' : ' and dashes are') + ' accepted.',
          'Your place in the text is saved, so the next prose exercise continues from it.'];
      },
    },
    benchmark: {
      name: 'Benchmark',
      build: benchmark,
      feeds: {},
      card: function () {
        return ['A steady, comfortable pace, as in relaxed practice. ' + BENCHMARK_TRIALS + ' trials of ' + (BENCHMARK_MINUTES === 1 ? 'one minute' : BENCHMARK_MINUTES + ' minutes') + '.',
          'Measurement only: the same kind of text every time, compared week to week. It never changes your training.'];
      },
    },
    targeted: {
      name: 'Targeted practice',
      build: generated({ targets: true, contrast: true, words: true, shares: TARGETED_SHARES, reportsMissingTargets: true }),
      feeds: { sequences: true, substitutions: true, slipEvidence: true },
      card: function (settings, exercise) { return targetedCard(exercise); },
    },
  };

  // The targeted card names what the exercise holds: the sequences in
  // training, the contrast words of slip pairs (FT.contrast), the words you
  // stumble on (FT.words), or a word chosen to practise. With contrast words
  // it asks for accuracy before speed. Before an exercise is built, it has
  // sequences.
  function targetedCard(exercise) {
    var sequences = !exercise || !!(exercise.targets && exercise.targets.length), pairs = (exercise && exercise.contrast) || [];
    var words = (exercise && exercise.wordTargets) || [], chosen = words.length === 1 && words[0].pinned ? words[0].key : null;
    var contrast = pairs.length ? 'words that help you tell ' + listed(pairs.map(function (p) { return p.intended + ' from ' + p.typed; })) : null;
    var mixed = [contrast, words.length && !chosen ? 'the words you stumble on, a few times each' : null].filter(Boolean);
    var pace = 'Your normal, relaxed pace' + (contrast ? ', accuracy before speed' : '') + '; keep the rhythm even.';
    if (chosen) return ['Everyday words, with ' + chosen + ' every few words. ' + pace, 'It brings ' + chosen + ' back often, never twice in a row, always among other words.'];
    if (!sequences && contrast && mixed.length === 1) return ['Everyday words, and some chosen for letters that are easy to swap. ' + pace, 'It mixes in ' + contrast + '.'];
    if (!sequences && mixed.length) return ['Everyday words, and some chosen for you. ' + pace, 'It mixes in ' + listed(mixed) + '.'];
    return ['Words that carry the sequences in your focus list. ' + pace,
      'It gives the sequences you are training many varied repetitions' + (mixed.length ? ', and mixes in ' + listed(mixed) : '') + '.'];
  }
  // a, b and c.
  function listed(items) { return items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0]; }

  function name(type) { return TYPES[type] ? TYPES[type].name : type; }
  // What the instruction card says. goal: how to type it; counts: what it
  // does with what you type. exercise: the one built (build's), if any.
  function instructions(type, settings, exercise) {
    var card = TYPES[type].card(settings, exercise);
    return { name: TYPES[type].name, goal: card[0], counts: card[1] };
  }
  function feeds(type, learner) { return !!(TYPES[type] && TYPES[type].feeds[learner]); }
  function build(ctx, o) { return TYPES[o.type].build(ctx, o); }

  FT.exercises = { name: name, instructions: instructions, feeds: feeds, build: build, benchmarkSampler: benchmarkSampler, TYPE_NAMES: Object.keys(TYPES),
    BURST_ROUND_MS: BURST_ROUND_MS, BURST_REST_MS: BURST_REST_MS, BENCHMARK_TRIALS: BENCHMARK_TRIALS, BENCHMARK_MINUTES: BENCHMARK_MINUTES };
})(globalThis.FT);
