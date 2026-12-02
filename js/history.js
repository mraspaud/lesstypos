// History: one compact entry per processed exercise, derived from its raw
// record. The progress views, the burst target and the exercise log read
// these entries; their schema is defined here only.
(function (FT) {
  'use strict';
  var MIN_WORDS = 50;

  // measured: what processing found (see trainer.process).
  function entry(raw, measured) {
    var m = measured, landings = m.keyStats.land, tags = FT.conditions.cleanTags(raw.tags);
    return {
      id: raw.id, type: raw.type, run: raw.run || undefined, tags: tags.length ? tags : undefined,
      startedAt: raw.startedAt, endedAt: raw.endedAt || undefined, durationMs: raw.durationMs, plannedMs: raw.planMs || undefined,
      benchmarkSet: raw.set || undefined, effort: raw.effort,
      words: m.metrics.words, wpm: m.metrics.wpm,
      firstAttemptAccuracy: m.metrics.firstAttemptAccuracy, randomFirstAttemptAccuracy: m.random.firstAttemptAccuracy,
      hesitationRate: m.hesitationRate, rhythmCv: m.rhythmCv, rollover: m.rollover, wordStartMs: m.wordStartMs,
      commonPairMs: m.commonPairs.ms, commonPairIntervals: m.commonPairs.n,
      cleanMs: m.cleanTimes, correctionMs: m.correction.ms, errors: m.correction.errors, pauseMs: m.pause.ms, presses: m.pause.presses,
      frontier: m.frontier, vocabularyDecision: m.vocabularyDecision || undefined, burstRounds: m.burstRounds || undefined,
      keyPresses: m.keyStats.keys, wrongPressLandings: Object.keys(landings).length ? landings : undefined,
    };
  }

  // The experimental fluency index (FT.fluency.index), when it has a scale:
  // fluencyWpm (A, predicted speed), effortlessWpm (B, effortless speed),
  // fluencyCoverage, and fluencyKeys, the multi-letter keys the reference was
  // typed with (none: left out).
  function withFluency(h, index) {
    if (!index) return h;
    h.fluencyWpm = index.wpm; h.effortlessWpm = index.effortlessWpm; h.fluencyCoverage = index.coverage;
    if (index.keys.length) h.fluencyKeys = index.keys;
    return h;
  }

  // Long enough, and timed, to compare with other exercises of its type.
  function isComparable(h) { return h.wpm != null && h.words >= MIN_WORDS; }
  function isComparableRelaxed(h) { return h.type === 'relaxed' && isComparable(h); }
  // Comparable relaxed practice with clean intervals in both populations, so
  // its pace can be measured (FT.fluency.pace).
  function isMeasuredRelaxed(h) { return isComparableRelaxed(h) && !!h.cleanMs && h.cleanMs.within.n > 0 && h.cleanMs.initial.n > 0; }
  // The last RECENT_RELAXED measured relaxed exercises that pass filter: what
  // the fluency index scales on and its time breakdown measures. Design
  // choice: 5. Relaxed practice is the pace the index is about.
  var RECENT_RELAXED = 5;
  function recentRelaxed(history, filter) {
    return history.filter(function (h) { return isMeasuredRelaxed(h) && (!filter || filter(h)); }).slice(-RECENT_RELAXED);
  }

  // Whether an exercise of a daily training was done on that local day.
  function trainedOn(history, day) {
    return history.some(function (h) { return h.run && FT.days.number(h.startedAt) === day; });
  }

  FT.history = { trainedOn: trainedOn, entry: entry, withFluency: withFluency, isComparable: isComparable, isComparableRelaxed: isComparableRelaxed,
    recentRelaxed: recentRelaxed, MIN_WORDS: MIN_WORDS };
})(globalThis.FT);
