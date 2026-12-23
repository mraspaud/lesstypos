// Effect measurement: does training help? A waiting-list control, a common
// design; it can overstate effects when people wait for help (Cunningham,
// Kypri & McCambridge 2013). A random half of the newly confirmed items waits
// WAITING_DAYS before it is trained (user decision: half, two weeks), and the
// change of the trained items is compared with the change of the waiting
// ones over the same days. Items: sequences with more errors or slower (the
// focus list trains both), and confirmed slip pairs (trained with contrast
// words, FT.contrast).
(function (FT) {
  'use strict';
  var WAITING_DAYS = 14;
  // The waiting list an exercise is stamped with (FT.trainer's record), and
  // the first one each kind of item joined: only an exercise stamped with a
  // list a kind joined draws for it or enrols an item of it, so what was in
  // training before keeps training. Slip pairs joined the second, when
  // contrast words gave them practice of their own.
  var WAITING_LIST = 2, JOINED = { sequence: 1, pair: 2 };
  // Whether an exercise stamped `stamp` (none for one stamped before the
  // waiting list) draws for items of `kind`.
  function drawsFor(kind, stamp) { return (stamp || 0) >= JOINED[kind]; }

  var itemKey = {
    sequence: function (key) { return 'sequence:' + key; },
    pair: function (expected, actual) { return 'pair:' + expected + '\u0000' + actual; },
  };

  // A 32-bit FNV-1a hash of a string (Fowler, Noll & Vo).
  function hash(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h;
  }
  // Whether an item waits: a draw seeded by its key, so a rebuild draws the same.
  function waits(key) { return FT.rng(hash(key))() < 0.5; }

  // An item is measured in the words the trainer did not choose for a
  // training target: prose, the random sample and frontier words (user
  // decision), so training an item never feeds its own measure.
  var MEASURED_SOURCES = ['random', 'frontier', 'prose'];
  function measuredSource(source) { return MEASURED_SOURCES.indexOf(source) >= 0; }
  // A timing record (FT.timing) typed in a measured word: the measured split
  // of a sequence's evidence (FT.evidence).
  function measuredRecord(r) { return measuredSource(r.source); }

  // What an exercise shows beside its sequences (which the model's evidence
  // measures): m: { words, analyses, options (the analysis options) }.
  // Returns { presses: { intended key: presses }, slips: { pair item key:
  // slips }, both in measured words, targeted: { sequence: words chosen for
  // it }, trainedWords: { word trained as itself (FT.words): times },
  // contrastPresses: { pair item key: presses of its intended key in its
  // contrast words (FT.generator's meta.contrast) } }.
  function tally(m) {
    var measured = m.analyses.filter(function (an, i) { return !!m.words[i].meta && measuredSource(m.words[i].meta.source); });
    return Object.assign({ targeted: targetedWords(m.words), trainedWords: trainedWords(m.words), contrastPresses: contrastPresses(m) }, slipTally(measured, m.options));
  }
  function contrastPresses(m) {
    var analysesOf = {}, intendedOf = {}, out = {};
    m.words.forEach(function (w, i) {
      var pair = w.meta && w.meta.contrast;
      if (!pair) return;
      var key = itemKey.pair(pair.intended, pair.typed);
      (analysesOf[key] || (analysesOf[key] = [])).push(m.analyses[i]);
      intendedOf[key] = pair.intended;
    });
    Object.keys(analysesOf).forEach(function (key) { out[key] = slipTally(analysesOf[key], m.options).presses[intendedOf[key]] || 0; });
    return out;
  }
  // A word trained as itself (FT.words: meta.wordTarget) is no carrier
  // chosen for a sequence.
  function targetedWords(words) { return countTargets(words, false); }
  function trainedWords(words) { return countTargets(words, true); }
  function countTargets(words, asWords) {
    var out = {};
    words.forEach(function (w) {
      if (w.meta && w.meta.target && !!w.meta.wordTarget === asWords) out[w.meta.target] = (out[w.meta.target] || 0) + 1;
    });
    return out;
  }
  // The presses of each intended key and the finger confusions among them
  // (FT.subs), as one substitution matrix of the measured words alone.
  function slipTally(analyses, options) {
    var subs = FT.subs.create(null);
    subs.ingest(analyses, { equivalence: options.equivalence });
    var st = subs.toJSON(), slips = {};
    Object.keys(st.slips).forEach(function (id) {
      var r = st.slips[id];
      if (r.kind === 'confusion') slips[itemKey.pair(r.expected, r.actual)] = r.count;
    });
    return { presses: st.opp, slips: slips };
  }

  function sum(a, b) { return a.map(function (x, i) { return x + b[i]; }); }
  // Adds one day's presses and slips into another, its sums kept to
  // DECIMALS places (design choice: far below any difference shown, and a
  // smaller profile).
  var DECIMALS = 1e4;
  function round(x) { return Math.round(x * DECIMALS) / DECIMALS; }
  function addInto(into, from) {
    Object.keys(from.presses).forEach(function (k) { into.presses[k] = (into.presses[k] || 0) + from.presses[k]; });
    Object.keys(from.slips).forEach(function (k) { into.slips[k] = round((into.slips[k] || 0) + from.slips[k]); });
    return into;
  }
  function emptyDay() { return { presses: {}, slips: {} }; }

  // What an exercise shows of one item: a sequence's [keystrokes, errors,
  // clean intervals, sum of their log time ratios], a slip pair's [presses
  // of its intended key, slips].
  function seenOf(item, seen) {
    if (item.kind === 'sequence') return ((seen.sequences || {})[item.key] || [0, 0, 0, 0]).slice();
    return [seen.presses[item.expected] || 0, seen.slips[keyOf(item)] || 0];
  }
  // The contrast pair that trains a slip pair (FT.contrast.fold), as its
  // contrast words name it.
  function contrastKey(pair) { var f = FT.contrast.fold(pair); return itemKey.pair(f.intended, f.typed); }
  function keyOf(item) { return item.kind === 'sequence' ? itemKey.sequence(item.key) : itemKey.pair(item.expected, item.actual); }
  function within(day, item) { return day >= item.day && day < item.day + WAITING_DAYS; }

  // Design choices: the item-periods each side needs to be compared (enough
  // for a t-interval to be fair), and how much of an item a period needs
  // before and after (keystrokes and timed keystrokes of a sequence; presses
  // of a slip pair's intended key, as the Errors page shows a pair, FT.subs).
  var MIN_EACH = 15, MIN_KEYSTROKES = 100, MIN_TIMED = 50, MIN_PRESSES = 30, CONFIDENCE = 0.95;
  // The measures: errors per keystroke and the mean log time ratio of a
  // sequence, each on the sequences confirmed for it (an item's reasons,
  // FT.stages), and slips per press of a slip pair's intended key.
  var MEASURES = [
    { measure: 'errors', kind: 'sequence', enough: function (v) { return v[0] >= MIN_KEYSTROKES; }, value: function (v) { return v[1] / v[0]; } },
    { measure: 'time', kind: 'sequence', enough: function (v) { return v[2] >= MIN_TIMED; }, value: function (v) { return v[3] / v[2]; } },
    { measure: 'slips', kind: 'pair', enough: function (v) { return v[0] >= MIN_PRESSES; }, value: function (v) { return v[1] / v[0]; } },
  ];
  function measuredOn(m, item) {
    return item.kind === m.kind && (item.kind !== 'sequence' || item.reasons.indexOf(m.measure) >= 0) && m.enough(item.before) && m.enough(item.after);
  }

  // The measures of the enrolled items. Each item's period is the
  // WAITING_DAYS from its confirmation, when a waiting item waits and a
  // trained one is trained; before it, the WAITING_DAYS up to and with its
  // confirmation. stored: toJSON's; evidence: { measuredWithin(key, from,
  // to) }, a sequence's measured split over the days in (from, to] (the
  // model's, FT.evidence).
  function create(stored, evidence) {
    var st = Object.assign({ recent: {}, items: {}, exempt: {} }, stored);

    // One exercise, on its day: seen: { sequences (its measured split) and
    // practice (keystrokes in chosen words), both FT.evidence's, and tally's
    // presses, slips, targeted and contrastPresses }. Its presses and slips
    // are kept for the slip pairs confirmed later, and it counts after the
    // items in their period; a slip pair's practice is the presses of its
    // intended key in its contrast words. A waiting sequence chosen by the
    // typist in its period (pinned), or inside a word trained as itself
    // (FT.words.practises), is marked practised: it stays in the comparison
    // as drawn (intention to treat), and the report counts it.
    function observe(seen, day) {
      var targeted = seen.targeted || {}, practice = seen.practice || {}, contrast = seen.contrastPresses || {};
      var words = Object.keys(seen.trainedWords || {});
      var practisedBy = function (key) { return !!targeted[key] || words.some(function (w) { return FT.words.practises(w, key); }); };
      addInto(st.recent[day] || (st.recent[day] = emptyDay()), seen);
      Object.keys(st.recent).forEach(function (d) { if (+d <= day - WAITING_DAYS) delete st.recent[d]; });
      Object.keys(st.items).forEach(function (k) {
        var item = st.items[k];
        if (!within(day, item)) return;
        item.after = sum(item.after, seenOf(item, seen)).map(round);
        if (item.kind !== 'sequence') { item.practice += contrast[contrastKey(item)] || 0; return; }
        item.practice += practice[item.key] || 0;
        if (item.waits && practisedBy(item.key)) item.practised = true;
      });
    }
    // A newly confirmed item ({ kind: 'sequence', key, reasons (the measures
    // it was confirmed on, FT.stages) } or { kind: 'pair', expected, actual }),
    // on the day it was confirmed; drawnToWait: whether the waiting list drew
    // it, as decided once, by the trainer. An item is enrolled once, and
    // never after it was exempted.
    function enrol(spec, day, drawnToWait) {
      var key = keyOf(spec);
      if (has(spec)) return st.items[key] || null;
      var item = Object.assign({}, spec, { day: day, waits: !!drawnToWait });
      item.before = beforeOf(item, day - WAITING_DAYS, day);
      item.after = item.before.map(function () { return 0; });
      item.practice = 0;
      return (st.items[key] = item);
    }
    // An item confirmed before the waiting list took its kind in, on that
    // day: it trains, and is never drawn nor compared (user decision: as
    // the sequences in training before the waiting list).
    function exempt(spec, day) { if (!has(spec)) st.exempt[keyOf(spec)] = day; }
    // Whether an item was enrolled or exempted: an item is decided once.
    function has(spec) { var key = keyOf(spec); return !!st.items[key] || key in st.exempt; }
    function beforeOf(item, from, to) {
      if (item.kind === 'sequence') return evidence.measuredWithin(item.key, from, to).map(round);
      return Object.keys(st.recent).filter(function (d) { return +d > from && +d <= to; })
        .reduce(function (total, d) { return sum(total, seenOf(item, st.recent[d])); }, [0, 0]);
    }
    function waitingNow(day) {
      return Object.keys(st.items).filter(function (k) { return st.items[k].waits && within(day, st.items[k]); });
    }
    // The sequences waiting their turn on `day`: [{ key, until (the day
    // their wait ends) }].
    function waitingSequences(day) {
      return waitingNow(day).map(function (k) { return st.items[k]; }).filter(function (item) { return item.kind === 'sequence'; })
        .map(function (item) { return { key: item.key, until: item.day + WAITING_DAYS }; });
    }

    // Trained against waiting on each measure, over the periods that are
    // over by `day`: the mean change of each, and the difference in change
    // with its Welch t-interval (FT.stats) once each side has MIN_EACH
    // item-periods.
    function report(day) {
      var items = Object.keys(st.items).map(function (k) { return st.items[k]; });
      var over = items.filter(function (item) { return day >= item.day + WAITING_DAYS; });
      return {
        items: { trained: items.filter(function (i) { return !i.waits; }).length, waiting: items.filter(function (i) { return i.waits; }).length, waitingNow: waitingNow(day).length },
        measures: MEASURES.map(function (m) { return comparison(m, over); }),
      };
    }
    function comparison(m, over) {
      var counted = over.filter(function (item) { return measuredOn(m, item); });
      // Each side: its items' changes, how many the typist practised by
      // choice, and their mean practice in chosen words (a manipulation
      // check: training should give the trained side far more).
      var arm = function (waiting) {
        var items = counted.filter(function (item) { return item.waits === waiting; });
        var changes = items.map(function (item) { return m.value(item.after) - m.value(item.before); });
        return { n: changes.length, change: FT.stats.mean(changes), changes: changes,
          practised: items.filter(function (item) { return item.practised; }).length,
          practice: FT.stats.mean(items.map(function (item) { return item.practice; })) };
      };
      var trained = arm(false), waiting = arm(true), enough = trained.n >= MIN_EACH && waiting.n >= MIN_EACH;
      return { measure: m.measure, kind: m.kind, trained: trained, waiting: waiting, enough: enough,
        difference: enough ? FT.stats.welchDifference(trained.changes, waiting.changes, CONFIDENCE) : null };
    }

    return { observe: observe, enrol: enrol, exempt: exempt, has: has, waitingNow: waitingNow, waitingSequences: waitingSequences, report: report,
      items: function () { return st.items; }, toJSON: function () { return st; } };
  }

  FT.effect = { WAITING_DAYS: WAITING_DAYS, WAITING_LIST: WAITING_LIST, JOINED: JOINED, drawsFor: drawsFor,
    MIN_EACH: MIN_EACH, MIN_KEYSTROKES: MIN_KEYSTROKES, MIN_TIMED: MIN_TIMED, MIN_PRESSES: MIN_PRESSES, CONFIDENCE: CONFIDENCE,
    itemKey: itemKey, waits: waits, measuredRecord: measuredRecord, tally: tally, create: create };
})(globalThis.FT);
