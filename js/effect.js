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
  // slips: { pair item key: slips } }.
  function observe(m) {
    var inMeasured = m.words.map(measured);
    return Object.assign({ sequences: sequenceTally(m.records, inMeasured) },
      slipTally(m.analyses.filter(function (an, i) { return inMeasured[i]; }), m.options));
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

  FT.effect = { WAITING_DAYS: WAITING_DAYS, itemKey: itemKey, waits: waits, observe: observe };
})(globalThis.FT);
