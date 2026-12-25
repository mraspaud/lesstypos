// Judgement of every typing context from its evidence (FT.evidence): which
// contexts are genuinely weak (error-prone) or hesitant (slow), judged
// against their backoff parent.
//
// Parent of a context = its shorter suffix (n-gram backoff hierarchy; Chen &
// Goodman 1998). Unigram parent = global.
// Errors: beta-binomial with empirical-Bayes prior strength per order (Efron &
// Morris 1975), centred on the parent's rate computed WITHOUT this context's own
// data. Flag when P(rate > parent) > 0.95 and the excess is practically
// meaningful.
// Latency: normal model on per-keystroke log IKI ratio (timing.js), prior
// centred on the parent, prior variance by method of moments.
// Explaining away (design choice): if a flagged child accounts for its
// parent's deficit, the parent is not flagged.
// Replication (user decision, 8 Dec): a context is flagged only when the
// deficit also shows on at least `minDays` separate local days, each day's
// sessions pooled (each day with >= minDayN observations, compared with the
// parent on the same day; FT.evidence.daysWorse). Credible but unreplicated
// deficits are reported as 'emerging', for each measure apart (unconfirmed:
// 'days').
// Enough typing (user decision, 24 Dec 2026): errors on a long context
// (cfg.minErrOrder characters or more) are confirmed only on cfg.minErrNLong
// keystrokes or more, recency-weighted; with fewer, a replicated deficit is
// 'emerging' (unconfirmed: 'typing'). A split-half check of a typist's
// exercises found such error flags made on little typing kept little of
// their excess in the other half, while pairs and slow sequences held up.
// Multiplicity: thousands of contexts are judged at once, so the weak and
// the hesitant ones are each flagged only as a posterior FDR set (Newton et
// al. 2004; Müller, Parmigiani & Rice 2006; FT.stats.posteriorFdrSet) at
// FDR_Q, on the probability of being worse than the parent by enough to
// matter (the excess the single test asks for), among the replicated ones,
// before parents are explained away by the children still flagged (design
// choice: as the slip pairs, FT.subs). The others are reported as
// 'emerging' (unconfirmed: 'set').
// Late keys (design choice): a key the keyboard sends late (FT.keyevents.lateKeys)
// has shifted timestamps. Its longer contexts are judged against a parent
// ending on the same key, so the shift cancels; the single key is judged
// against all keys, so its latency is not judged (lateKey). Errors are.
// Redundancy (design choice): a child whose parent has (almost) no data
// besides the child's own is not judged separately; it carries no information
// beyond its parent and must not explain the parent away.
(function (FT) {
  'use strict';
  var S = FT.stats, E = FT.evidence;
  // Design choice: a parent's error rate is bounded to [MIN_RATE, MAX_RATE]
  // before it centres a prior (so a context is never judged against 0).
  var MIN_RATE = 1e-4, MAX_RATE = 0.5, FDR_Q = 0.05;
  // Design choices for the hyperparameters' estimation: which contexts inform
  // it, the defaults when too few do, and the bounds the estimates keep to.
  var HYPER = {
    errorsMinCount: 30, latencyMinCount: 10, minContexts: 5,
    kappa: { fallback: 200, unbounded: 2000, min: 20, max: 2000 },
    sigma2: { fallback: 0.1, min: 1e-3 },
    tau2: { fallback: 0.05, min: 0.0025, max: 0.5 },
  };
  function clamp(x, lo, hi) { return Math.min(Math.max(x, lo), hi); }

  // The posterior of one context's error rate (beta-binomial) and mean log
  // time ratio (normal), each shrunk towards its parent's estimate.
  function posterior(evidence, parentRate, parentMu, hyper) {
    var kappa = hyper.kappa, m = clamp(parentRate, MIN_RATE, MAX_RATE);
    var alpha = kappa * m + evidence.errors, beta = kappa * (1 - m) + (evidence.count - evidence.errors);
    var precision = 1 / hyper.tau2 + evidence.latencyCount / hyper.sigma2;
    return { m: m, alpha: alpha, beta: beta, rate: alpha / (alpha + beta), parentMu: parentMu, timed: evidence.latencyCount > 0,
      mu: (parentMu / hyper.tau2 + evidence.latencySum / hyper.sigma2) / precision, sd: Math.sqrt(1 / precision) };
  }
  // The posterior probability of an error rate above rate, and of a mean
  // log time ratio above the parent's by more than logExcess.
  function pErrorsAbove(post, rate) { return 1 - S.betaCdf(Math.min(rate, 1), post.alpha, post.beta); }
  function pSlowerBy(post, logExcess) { return S.normCdf((post.mu - post.parentMu - logExcess) / post.sd); }

  // Judges one context's evidence against its parent's estimate (made
  // without that evidence). meansOnly: only the shrunk estimates, and the
  // parent's rate as it is judged against.
  function judge(evidence, parentRate, parentMu, hyper, cfg, meansOnly) {
    var post = posterior(evidence, parentRate, parentMu, hyper), m = post.m, rate = post.rate, mu = post.mu;
    if (meansOnly) return { errorRate: rate, mu: mu, parentErrorRate: m };
    var pWorse = pErrorsAbove(post, m);
    var pSlower = post.timed ? pSlowerBy(post, 0) : 0.5;
    var insufficient = evidence.count < cfg.minN;
    var weak = !insufficient && pWorse > cfg.pFlag && rate - m >= cfg.minErrAbs && rate / m >= cfg.minErrRel;
    var pWorseMatters = pErrorsAbove(post, Math.max(m + cfg.minErrAbs, m * cfg.minErrRel));
    var latRel = Math.exp(mu - parentMu);
    var pSlowerMatters = post.timed ? pSlowerBy(post, Math.log(cfg.minLatRel)) : 0;
    var hesitant = evidence.latencyCount >= cfg.minN && pSlower > cfg.pFlag && latRel >= cfg.minLatRel;
    return { errorRate: rate, parentErrorRate: m, pWorse: pWorse, pWorseMatters: pWorseMatters, mu: mu, muSd: post.sd, parentMu: parentMu,
      latRel: latRel, pSlower: pSlower, pSlowerMatters: pSlowerMatters, weak: weak, hesitant: hesitant, insufficient: insufficient };
  }

  // Method-of-moments hyperparameters of one order: kappa, the prior strength
  // of error rates; sigma2, the keystroke variance of log time ratios (for
  // words, FT.words, the variance of occurrences' times, each one trial);
  // tau2, the variance of contexts' mean log ratios around their parents'.
  // items: [{ evidence, parentRate, parentMu }].
  // prior: { kappa (its bounds), errorsMinCount } in place of HYPER's.
  function hyperFor(items, prior) {
    var sigma2 = keystrokeVariance(items), p = Object.assign({}, HYPER, prior);
    return { kappa: priorStrength(items, p), sigma2: sigma2, tau2: contextVariance(items, sigma2) };
  }
  function priorStrength(items, p) {
    var bounds = p.kappa, big = items.filter(function (x) { return x.evidence.count >= p.errorsMinCount; });
    var kappa = bounds.fallback;
    if (big.length >= HYPER.minContexts) {
      var spread = 0, sampling = 0, binomial = 0;
      big.forEach(function (x) {
        var r = x.evidence.errors / x.evidence.count, m = Math.max(x.parentRate, MIN_RATE);
        spread += (r - m) * (r - m); sampling += m * (1 - m) / x.evidence.count; binomial += m * (1 - m);
      });
      spread /= big.length; sampling /= big.length; binomial /= big.length;
      kappa = spread - sampling > 1e-9 ? binomial / (spread - sampling) - 1 : bounds.unbounded;
    }
    return clamp(kappa, bounds.min, bounds.max);
  }
  function keystrokeVariance(items) {
    var squares = 0, df = 0;
    items.forEach(function (x) {
      var e = x.evidence;
      if (e.latencyCount >= 2) { squares += e.latencySquares - e.latencySum * e.latencySum / e.latencyCount; df += e.latencyCount - 1; }
    });
    return df > 0 ? Math.max(squares / df, HYPER.sigma2.min) : HYPER.sigma2.fallback;
  }
  function contextVariance(items, sigma2) {
    var timed = items.filter(function (x) { return x.evidence.latencyCount >= HYPER.latencyMinCount; });
    var tau2 = HYPER.tau2.fallback;
    if (timed.length >= HYPER.minContexts) {
      var observed = 0, sampling = 0;
      timed.forEach(function (x) {
        var d = x.evidence.latencySum / x.evidence.latencyCount - x.parentMu;
        observed += d * d; sampling += sigma2 / x.evidence.latencyCount;
      });
      tau2 = (observed - sampling) / timed.length;
    }
    return clamp(tau2, HYPER.tau2.min, HYPER.tau2.max);
  }

  // Judgement of every context on `day`, in steps:
  //   aggregate evidence -> global prior -> judge each order against its
  //   parent -> confirm across days -> hold back the errors of long
  //   contexts typed too little -> keep a posterior FDR set of each kind ->
  //   explain parents away -> keep the sets again -> label.
  // Explaining away can remove the most probable parents, so the selection
  // runs again on what is still flagged (it can only shrink), and the bound
  // holds for the sets finally flagged. A parent explained away by a child
  // that this second selection leaves out stays explained away (design
  // choice: one pass).
  // Reads the state, never changes it.
  function evaluate(state, cfg, day) {
    var agg = aggregateAll(state, cfg, day);
    var prior = globalPrior(agg);
    var j = judgeByOrder(state, cfg, agg, prior, day);
    confirmAcrossDays(state, cfg, j.out);
    awaitEnoughTyping(cfg, j.out);
    var bars = keepFdrSets(j.out);
    explainAway(state, cfg, j.out, agg, j.hypers, day, bars);
    keepFdrSets(j.out);
    labelStates(j.out);
    return { get: function (k) { return j.out[k]; }, all: j.out, hyper: j.hypers, global: prior,
      late: Object.keys(state.late || {}).sort(),
      forStages: function (k) { return stagesView(state, cfg, agg, j.out[k], j.hypers); } };
  }

  // What the training stages read of a context (FT.stages): the
  // probabilities of a deficit of at least half the margin that flags a
  // context, in errors and in time, on all its typing and on its recent
  // typing (FT.evidence.recentTyping; null without enough of it), both
  // judged against the parent's estimate with the order's prior, as all
  // typing is (design choice). A late key's time is not judged.
  // Limitation: the parent's estimate is that of all its typing, weighted
  // as the context's own (parentEstimate), not of its typing on the recent
  // days alone, so a day sloppy on every key counts against the context
  // beyond what it raises that estimate; a day weighs heavily in it, which
  // the hysteresis of the stages (FT.stages) leaves room for.
  function stagesView(state, cfg, agg, c, hypers) {
    var recent = E.recentTyping(state, c.key, cfg), hyper = hypers[c.order];
    var deficits = function (evidence) { return halfMarginDeficits(evidence, c.parentErrorRate, c.parentMu, hyper, cfg, !c.lateKey); };
    return { all: deficits(agg[c.key]), recent: recent && deficits(recent) };
  }
  // The probabilities of a deficit of at least half the margin that flags
  // an item, in errors and, when its time is judged (timeJudged), in time.
  function halfMarginDeficits(evidence, parentRate, parentMu, hyper, cfg, timeJudged) {
    var post = posterior(evidence, parentRate, parentMu, hyper);
    return { errors: pErrorsAbove(post, post.m + cfg.minErrAbs / 2),
      time: !timeJudged || !post.timed ? 0 : pSlowerBy(post, Math.log(1 + (cfg.minLatRel - 1) / 2)) };
  }

  function aggregateAll(state, cfg, day) {
    var agg = {};
    Object.keys(state.contexts).forEach(function (k) { agg[k] = E.aggregate(state.contexts[k], day, cfg); });
    return agg;
  }

  // Unigrams are judged against all typing: the pooled unigram evidence.
  function globalPrior(agg) {
    var all = { count: 0, errors: 0, latencyCount: 0, latencySum: 0 };
    Object.keys(agg).forEach(function (k) { if (k.length === 1) addEvidence(all, agg[k]); });
    return { rate: (all.errors + 1) / (all.count + 2), mu: all.latencyCount ? all.latencySum / all.latencyCount : 0 };
  }
  function addEvidence(sum, e) {
    sum.count += e.count; sum.errors += e.errors; sum.latencyCount += e.latencyCount; sum.latencySum += e.latencySum;
  }

  // Ascending order, so each parent is judged before its children.
  function judgeByOrder(state, cfg, agg, prior, day) {
    var out = {}, hypers = {}, keys = Object.keys(agg);
    for (var order = 1; order <= E.MAX_ORDER; order++) {
      var items = keys.filter(function (k) { return k.length === order; })
        .map(function (k) { return parentEstimate(state, cfg, k, order, agg, out, hypers, prior, day); });
      var hyper = hypers[order] = hyperFor(items);
      items.forEach(function (x) {
        var r = judge(x.evidence, x.parentRate, x.parentMu, hyper, cfg), e = x.evidence;
        r.key = x.key; r.order = order; r.parent = order > 1 ? x.key.slice(1) : null;
        r.n = e.count; r.errors = e.errors; r.latN = e.latencyCount;
        r.rawMu = e.latencyCount ? e.latencySum / e.latencyCount : null; // measured mean log ratio (no shrinkage)
        if (x.redundant) { r.redundant = true; r.weak = false; r.hesitant = false; }
        if (order === 1 && state.late && state.late[x.key]) { r.lateKey = true; r.hesitant = false; }
        out[x.key] = r;
      });
    }
    return { out: out, hypers: hypers };
  }

  // The parent's estimate without this child's own data, weighted with the
  // child's weights (a comparison matched in time).
  function parentEstimate(state, cfg, k, order, agg, out, hypers, prior, day) {
    var item = { key: k, evidence: agg[k], parentRate: prior.rate, parentMu: prior.mu, redundant: false };
    var parentKey = k.slice(1), parent = order > 1 && out[parentKey];
    if (!parent) return item;
    var parentWithout = E.minus(E.aggregateWith(state.contexts[parentKey], E.weightsFor(state.contexts[k], day, cfg)), agg[k]);
    var estimate = judge(parentWithout, parent.parentErrorRate, parent.parentMu, hypers[order - 1], cfg, true);
    item.parentRate = estimate.errorRate; item.parentMu = estimate.mu; item.redundant = parentWithout.count < cfg.minN;
    return item;
  }

  // Each kind of flag, the measure it is on and the probability its
  // posterior FDR set reads.
  var ERRORS = { flag: 'weak', measure: 'errors', matters: 'pWorseMatters' }, TIME = { flag: 'hesitant', measure: 'time', matters: 'pSlowerMatters' };
  var KINDS = [ERRORS, TIME];
  // A deficit credible on its own but not confirmed (why): seen on too few
  // days ('days'), in errors of a long context typed too little ('typing'),
  // or outside its kind's set ('set').
  function unconfirmed(c, kind, why) {
    c.unconfirmed = c.unconfirmed || { errors: null, time: null };
    c.unconfirmed[kind.measure] = why;
  }

  function confirmAcrossDays(state, cfg, out) {
    var pooled = E.pooledLastDay(state);
    replicate(out, function (k) { return E.daysWorse(state, k, cfg, pooled); }, cfg);
  }
  // Keeps the flags replicated on cfg.minDays days or more; daysWorse(key):
  // { errors, latency }, the days it did worse on.
  function replicate(out, daysWorse, cfg) {
    Object.keys(out).forEach(function (k) {
      var c = out[k];
      if (!(c.weak || c.hesitant)) { c.errDays = c.latDays = null; return; }
      var worse = daysWorse(k);
      c.errDays = worse.errors; c.latDays = worse.latency;
      var replicated = { errors: worse.errors >= cfg.minDays, time: worse.latency >= cfg.minDays };
      KINDS.forEach(function (kind) {
        if (!c[kind.flag] || replicated[kind.measure]) return;
        c[kind.flag] = false; unconfirmed(c, kind, 'days');
      });
    });
  }

  // A long context's errors wait for enough typing (see the top).
  function awaitEnoughTyping(cfg, out) {
    Object.keys(out).forEach(function (k) {
      var c = out[k];
      if (c.weak && typedTooLittleForErrors(c.order, c.n, cfg)) { c.weak = false; unconfirmed(c, ERRORS, 'typing'); }
    });
  }
  function typedTooLittleForErrors(order, n, cfg) { return order >= cfg.minErrOrder && n < cfg.minErrNLong; }

  // The contexts outside the posterior FDR set of a kind are not flagged for
  // it; credible on their own, they are emerging unless flagged for the
  // other kind (labelStates). Returns each set's bar, the smallest
  // probability it selects.
  function keepFdrSets(out) {
    var all = Object.keys(out).map(function (k) { return out[k]; }), bars = {};
    KINDS.forEach(function (kind) {
      var flagged = all.filter(function (c) { return c[kind.flag]; });
      var bar = bars[kind.flag] = S.posteriorFdrCutoff(flagged.map(function (c) { return c[kind.matters]; }), FDR_Q);
      flagged.forEach(function (c) {
        if (c[kind.matters] < bar) { c[kind.flag] = false; unconfirmed(c, kind, 'set'); }
      });
    });
    return bars;
  }

  // A flagged parent whose deficit is accounted for by its flagged children
  // is not flagged itself. Highest order first. It stays flagged only if its
  // other keystrokes pass the single test (for the errors of a long context,
  // on enough typing) and reach the bar of its kind's posterior FDR set
  // (bars); credible on them but below the bar, it is emerging, as the
  // contexts left out of the set. Either way its judgement for that kind
  // then rests on their probability.
  function explainAway(state, cfg, out, agg, hypers, day, bars) {
    var flagged = function (c) { return c && (c.weak || c.hesitant); };
    for (var order = E.MAX_ORDER; order >= 2; order--) {
      var kidsByParent = {};
      Object.keys(out).forEach(function (k) {
        var c = out[k];
        if (c.order === order && flagged(c)) (kidsByParent[c.parent] = kidsByParent[c.parent] || []).push(k);
      });
      Object.keys(kidsByParent).forEach(function (parentKey) {
        var p = out[parentKey];
        if (!flagged(p)) return;
        var kids = kidsByParent[parentKey], parentWeights = E.weightsFor(state.contexts[parentKey], day, cfg), rest = agg[parentKey];
        kids.forEach(function (kid) { rest = E.minus(rest, E.aggregateWith(state.contexts[kid], parentWeights)); });
        var r = judge(rest, p.parentErrorRate, p.parentMu, hypers[order - 1], cfg);
        if (typedTooLittleForErrors(p.order, rest.count, cfg)) r.weak = false;
        KINDS.forEach(function (kind) {
          if (!p[kind.flag]) return;
          if (r[kind.flag]) p[kind.matters] = r[kind.matters];
          if (r[kind.flag] && p[kind.matters] >= bars[kind.flag]) return;
          p[kind.flag] = false; p.explainedBy = kids;
          if (r[kind.flag]) unconfirmed(p, kind, 'set');
        });
      });
    }
  }

  // Credible but not confirmed (emerging): unreplicated, typed too little
  // (the errors of a long context), or outside its kind's FDR set, and not
  // flagged otherwise, also once explained away.
  function labelStates(out) {
    Object.keys(out).forEach(function (k) {
      var c = out[k];
      c.state = c.insufficient ? 'insufficient' : c.redundant ? 'redundant'
        : c.weak ? 'weak' : c.hesitant ? 'hesitant' : c.unconfirmed ? 'emerging' : 'ok';
    });
  }

  // Why a context is judged as it is (the Sequences page).
  function explain(state, cfg, evaluation, key) {
    var c = evaluation.get(key);
    var ctx = state.contexts[key];
    if (!c) return null;
    var pending = c.unconfirmed || { errors: null, time: null };
    return {
      key: key, parent: c.parent, order: c.order, state: c.state, stage: ctx.stage,
      n: c.n, errors: c.errors, errorRate: c.errorRate, parentErrorRate: c.parentErrorRate, pWorse: c.pWorse, pWorseMatters: c.pWorseMatters,
      latency: { n: c.latN, ratio: Math.exp(c.mu), parentRatio: Math.exp(c.parentMu), relative: c.latRel, pSlower: c.pSlower, pSlowerMatters: c.pSlowerMatters },
      explainedBy: c.explainedBy || null, redundant: !!c.redundant, lateKey: !!c.lateKey,
      flagged: { errors: !!c.weak, time: !!c.hesitant }, unconfirmed: pending, outsideFdrSet: pending.errors === 'set' || pending.time === 'set',
      errorDays: c.errDays, latencyDays: c.latDays, minDays: cfg.minDays, minDayN: cfg.minDayN, minErrNLong: cfg.minErrNLong, minErrOrder: cfg.minErrOrder,
      examples: ctx.examples.slice().reverse(),
      sessions: ctx.buckets.reduce(function (n, b) { return n + E.sessionsIn(b); }, 0),
    };
  }

  // The steps of the judgement that other kinds of items share (FT.words):
  // judge one item against its expected rate and time, the hyperparameters
  // of a population of items, replication by day, the posterior FDR sets,
  // the labels, and the probabilities the stages read.
  FT.judgement = { evaluate: evaluate, explain: explain,
    items: { judge: judge, hyperFor: hyperFor, replicate: replicate, keepFdrSets: keepFdrSets, labelStates: labelStates, halfMarginDeficits: halfMarginDeficits } };
})(globalThis.FT);
