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

  FT.effect = { WAITING_DAYS: WAITING_DAYS, itemKey: itemKey, waits: waits };
})(globalThis.FT);
