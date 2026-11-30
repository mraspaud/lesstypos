// Effect measurement: does training help? A waiting-list control, a standard
// design in intervention studies (e.g. Cunningham, Kypri & McCambridge
// 2013): a random half of the newly confirmed items (weak sequences and slip
// pairs) waits WAITING_DAYS before it is trained (user decision: half, two
// weeks), and the change of the trained items is compared with the change of
// the waiting ones over the same days.
(function (FT) {
  'use strict';
  var WAITING_DAYS = 14;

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

  // What an exercise shows of every item, in the words the trainer did not
  // choose for a training target: prose, the random sample and frontier
  // words (user decision), so training an item never feeds its own measure.
  var MEASURED_SOURCES = ['random', 'frontier', 'prose'];
  function measured(word) { return !!word.meta && MEASURED_SOURCES.indexOf(word.meta.source) >= 0; }

  // m: { words, analyses, records (FT.timing.extract), options (the analysis
  // options) }. Returns { sequences: { key: [keystrokes, errors, timed,
  // sum of log time ratios] }, presses: { intended key: presses },
  // slips: { pair item key: slips }, chosen: { sequence: words chosen for it } }.
  function tally(m) {
    var inMeasured = m.words.map(measured);
    return Object.assign({ sequences: sequenceTally(m.records, inMeasured), chosen: chosenFor(m.words) },
      slipTally(m.analyses.filter(function (an, i) { return inMeasured[i]; }), m.options));
  }
  function chosenFor(words) {
    var out = {};
    words.forEach(function (w) { if (w.meta && w.meta.target) out[w.meta.target] = (out[w.meta.target] || 0) + 1; });
    return out;
  }
  // Each keystroke counts for its contexts (FT.evidence) that lie wholly in
  // measured words; its time is its clean log ratio to the exercise's typical
  // interval (FT.timing).
  function sequenceTally(records, inMeasured) {
    var out = {};
    records.forEach(function (r, i) {
      if (r.t === null) return;
      var full = (r.ctx || '') + r.ch, timed = r.clean && r.logRatio != null && isFinite(r.logRatio);
      for (var k = 1; k <= Math.min(FT.evidence.MAX_ORDER, full.length) && i - k + 1 >= 0 && inMeasured[records[i - k + 1].wordIndex]; k++) {
        var key = full.slice(-k), t = out[key] || (out[key] = [0, 0, 0, 0]);
        t[0]++; t[1] += r.err;
        if (timed) { t[2]++; t[3] += r.logRatio; }
      }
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
  // Adds one tally into another, its sums kept to DECIMALS places (design
  // choice: far below any difference shown, and a smaller profile).
  var DECIMALS = 1e4;
  function round(x) { return Math.round(x * DECIMALS) / DECIMALS; }
  function addInto(into, from) {
    Object.keys(from.sequences).forEach(function (k) { into.sequences[k] = sum(into.sequences[k] || [0, 0, 0, 0], from.sequences[k]).map(round); });
    Object.keys(from.presses).forEach(function (k) { into.presses[k] = (into.presses[k] || 0) + from.presses[k]; });
    Object.keys(from.slips).forEach(function (k) { into.slips[k] = round((into.slips[k] || 0) + from.slips[k]); });
    return into;
  }
  function emptyTally() { return { sequences: {}, presses: {}, slips: {} }; }

  // What a tally shows of one item: a sequence's [keystrokes, errors, timed,
  // sum of log time ratios], a slip pair's [presses of its intended key, slips].
  function seenOf(item, tally) {
    if (item.kind === 'sequence') return (tally.sequences[item.key] || [0, 0, 0, 0]).slice();
    return [tally.presses[item.expected] || 0, tally.slips[keyOf(item)] || 0];
  }
  function keyOf(item) { return item.kind === 'sequence' ? itemKey.sequence(item.key) : itemKey.pair(item.expected, item.actual); }
  function within(day, item) { return day >= item.day && day < item.day + WAITING_DAYS; }

  // Design choices: the item-periods each side needs to be compared, and how
  // much of an item a period needs before and after (keystrokes and timed
  // keystrokes of a sequence; presses of a slip pair's intended key, as the
  // Errors page shows a pair, FT.subs).
  var MIN_EACH = 5, MIN_KEYSTROKES = 20, MIN_TIMED = 10, MIN_PRESSES = 30, CONFIDENCE = 0.95;
  // The measures: errors per keystroke and the mean log time ratio of a
  // sequence, slips per press of a slip pair's intended key.
  var MEASURES = [
    { measure: 'errors', kind: 'sequence', enough: function (v) { return v[0] >= MIN_KEYSTROKES; }, value: function (v) { return v[1] / v[0]; } },
    { measure: 'time', kind: 'sequence', enough: function (v) { return v[2] >= MIN_TIMED; }, value: function (v) { return v[3] / v[2]; } },
    { measure: 'slips', kind: 'pair', enough: function (v) { return v[0] >= MIN_PRESSES; }, value: function (v) { return v[1] / v[0]; } },
  ];

  // The measures of the enrolled items. Each item's period is the
  // WAITING_DAYS from its confirmation, when a waiting item waits and a
  // trained one is trained; before it, the WAITING_DAYS up to and with its
  // confirmation. stored: toJSON's.
  function create(stored) {
    var st = Object.assign({ recent: {}, items: {} }, stored);

    // One exercise's tally (FT.effect.tally), on its day: kept for the items
    // confirmed later, and counted after the items in their period. A
    // waiting item practised by choice in its period (a sequence pinned by
    // the typist) is no longer untrained, so it leaves the comparison.
    function observe(seen, day) {
      var chosen = seen.chosen || {};
      seen = addInto(emptyTally(), seen);
      addInto(st.recent[day] || (st.recent[day] = emptyTally()), seen);
      Object.keys(st.recent).forEach(function (d) { if (+d <= day - WAITING_DAYS) delete st.recent[d]; });
      Object.keys(st.items).forEach(function (k) {
        var item = st.items[k];
        if (!within(day, item)) return;
        item.after = sum(item.after, seenOf(item, seen));
        if (item.waits && item.kind === 'sequence' && chosen[item.key]) item.practised = true;
      });
    }
    // A newly confirmed item ({ kind: 'sequence', key } or { kind: 'pair',
    // expected, actual }), on the day it was confirmed; the waiting list
    // draws whether it waits. An item is enrolled once.
    function enrol(spec, day) {
      var key = keyOf(spec);
      if (st.items[key]) return st.items[key];
      var item = Object.assign({}, spec, { day: day, waits: waits(key) });
      item.before = Object.keys(st.recent).filter(function (d) { return +d > day - WAITING_DAYS && +d <= day; })
        .reduce(function (total, d) { return sum(total, seenOf(item, st.recent[d])); }, seenOf(item, emptyTally()));
      item.after = item.before.map(function () { return 0; });
      return (st.items[key] = item);
    }
    function waitingNow(day) {
      return Object.keys(st.items).filter(function (k) { return st.items[k].waits && within(day, st.items[k]); });
    }

    // Trained against waiting on each measure, over the periods that are
    // over by `day`: the mean change of each, and the difference in change
    // with its bootstrap interval once each side has MIN_EACH item-periods.
    function report(day) {
      var items = Object.keys(st.items).map(function (k) { return st.items[k]; });
      var over = items.filter(function (item) { return day >= item.day + WAITING_DAYS; });
      return {
        items: { trained: items.filter(function (i) { return !i.waits; }).length, waiting: items.filter(function (i) { return i.waits; }).length, waitingNow: waitingNow(day).length },
        measures: MEASURES.map(function (m, index) { return comparison(m, over, index); }),
      };
    }
    function comparison(m, over, index) {
      var counted = over.filter(function (item) { return item.kind === m.kind && !item.practised && m.enough(item.before) && m.enough(item.after); });
      var arm = function (waiting) {
        var changes = counted.filter(function (item) { return item.waits === waiting; }).map(function (item) { return m.value(item.after) - m.value(item.before); });
        return { n: changes.length, change: FT.stats.mean(changes), changes: changes };
      };
      var trained = arm(false), waiting = arm(true), enough = trained.n >= MIN_EACH && waiting.n >= MIN_EACH;
      var rng = FT.rng(7919 * (index + 1) + 31 * trained.n + waiting.n);   // seeded, so the page shows the same interval each time
      return { measure: m.measure, trained: trained, waiting: waiting, enough: enough,
        difference: enough ? FT.stats.bootstrapDifference(trained.changes, waiting.changes, rng, CONFIDENCE) : null };
    }

    return { observe: observe, enrol: enrol, waitingNow: waitingNow, report: report,
      items: function () { return st.items; }, toJSON: function () { return st; } };
  }

  FT.effect = { WAITING_DAYS: WAITING_DAYS, MIN_EACH: MIN_EACH, MIN_KEYSTROKES: MIN_KEYSTROKES, MIN_TIMED: MIN_TIMED, MIN_PRESSES: MIN_PRESSES, CONFIDENCE: CONFIDENCE,
    itemKey: itemKey, waits: waits, tally: tally, create: create };
})(globalThis.FT);
