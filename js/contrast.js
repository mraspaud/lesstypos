// Contrast words for a confirmed slip pair (FT.subs: x typed where y was
// due), inside targeted practice.
// Design choice: contrast (minimal-pair) training is plausible but untested
// in typing; it is our own synthesis.
(function (FT) {
  'use strict';
  // Design choice: contrast words come from the RANKS most common words, the
  // reach of a target's carriers at a small vocabulary (FT.generator); beyond
  // it, names and abbreviations creep in (chad, dan, walt).
  var RANKS = 3000;

  FT.contrast = { RANKS: RANKS };
})(globalThis.FT);
