// Recurring substitution analysis (expected x typed as y).
// Opportunities are presses of the intended key: a declared multi-letter key
// (FT.presses.ofTarget) is a key of its own, so a th press is not a t
// opportunity. The typed press decides what was typed (a qu press for th is
// one th->qu slip, a th press where t was due one t->th slip), and the wrong
// presses on one intended key share one slip (user decision: one key action
// is one mistake).
// Kinds of slips: finger confusions (a letter key for another) are the ones
// that can be confirmed. Letters typed early (premature, FT.align) are
// sequencing errors; slips of capitals, of punctuation and other non-letters,
// and of the separators are kept apart too, and confirm nothing.
// Rate P(y | x) = count(x->y) / opportunities(x), shrunk toward a global base
// rate per pair: (count + a*m) / (opp + a), m = total subs / (total opps * K),
// with a = SHRINKAGE and K = BASE_SPREAD (design choices). Independent of FT.model.
// Confirmed pairs: like a sequence (FT.judgement), a pair is confirmed when
// its rate is credibly above the base rate, P > CONFIRM_P under the beta
// posterior of the shrunk rate (Efron & Morris 1975), by enough to matter
// (the shrunk rate at least MIN_EXCESS above the base rate and MIN_RATIO times
// it: the design choices that flag a sequence, FT.model's minErrAbs and
// minErrRel), and it was seen in MIN_SESSIONS separate sessions (user
// decision: replication). Design choice:
// a session counts once it holds at least SESSION_MIN_SLIPS of the pair's
// slips (half of an ambiguous alignment or a shared press). Slips typed in
// speed bursts are counted but are no evidence (user decision).
// Swapped letters (transpositions, Salthouse 1986) are their own kind of slip:
// counted per intended letter pair over that pair's occurrences in targets.
(function (FT) {
  'use strict';
  var MAX_EXAMPLES = 20, SHRINKAGE = 50, BASE_SPREAD = 30, MIN_OPPORTUNITIES = 20;
  var CONFIRM_P = 0.95, MIN_EXCESS = 0.005, MIN_RATIO = 1.25, MIN_SESSIONS = 2, SESSION_MIN_SLIPS = 0.5;

  // meta.equivalence: FT.text.equivalence, as for the analyses. meta.confirms:
  // false for typing whose slips are counted but confirm nothing (speed
  // bursts, user decision).
  function create(state) {
    var st = Object.assign({ opp: {}, evidenceOpp: {}, slips: {}, swaps: {}, pairOpp: {} }, state);

    function ingest(words, meta) {
      meta = meta || {};
      var equivalence = meta.equivalence || FT.text.equivalence(), canon = equivalence.canon, confirms = meta.confirms !== false;
      for (var i = 0; i < words.length; i++) {
        var an = words[i];
        var target = Array.from(an.P).map(canon), keys = intendedKeys(target, an.presses.target);
        countOpportunities(target, keys, equivalence, confirms);
        recordSwaps(an, target, meta);
        recordSlips(an, target, keys, meta, canon, confirms);
      }
    }

    // The intended keys of a word: each target press with the positions it
    // covers (list), and the press at each position (at); a multi-letter key
    // goes by its lowercase name.
    function intendedKeys(target, pressOf) {
      var list = [], at = [];
      target.forEach(function (ch, pos) {
        var last = list[list.length - 1];
        if (last && pressOf[pos] === pressOf[pos - 1]) { last.chars += ch; last.length++; } else list.push(last = { chars: ch, start: pos, length: 1 });
        at.push(last);
      });
      list.forEach(function (k) { k.name = pressName(k.chars); });
      return { list: list, at: at };
    }
    function pressName(chars) { return Array.from(chars).length > 1 ? chars.toLowerCase() : chars; }

    // Each press of an intended key is an opportunity for a slip; so is each
    // pair of different letters, for a swap.
    function countOpportunities(target, keys, equivalence, confirms) {
      keys.list.forEach(function (k) {
        st.opp[k.name] = (st.opp[k.name] || 0) + 1;
        if (confirms) st.evidenceOpp[k.name] = (st.evidenceOpp[k.name] || 0) + 1;
      });
      for (var p = 0; p + 1 < target.length; p++) {
        var letters = target[p] + target[p + 1];
        if (!equivalence.same(target[p], target[p + 1])) st.pairOpp[letters] = (st.pairOpp[letters] || 0) + 1;
      }
    }
    // The letters around position pos, with `marked` in brackets in its place.
    function contextAround(target, pos, marked, length) {
      return target.slice(Math.max(0, pos - 3), pos).join('') + '[' + marked + ']' + target.slice(pos + length, pos + length + 3).join('');
    }
    function keepExample(r, example) {
      r.examples.push(example);
      if (r.examples.length > MAX_EXAMPLES) r.examples.shift();
    }

    // The typed press decides what was typed for an intended key: a press
    // belongs to the intended key its first keystroke landed on, and a slip
    // is a wrong press there, a substitution or a letter that a multi-letter
    // press added (a th press where t was due). One press is one mistake:
    // the wrong presses on one intended key share at most one slip, in
    // proportion to their weights (the share of alignments that has them).
    function recordSlips(an, target, keys, meta, canon, confirms) {
      var owner = pressOwners(an, keys), byKey = {};
      an.events.forEach(function (e) {
        var press = an.presses.typed[e.idx], key = owner[press];
        if (!(e.type === 'sub' || (e.type === 'ins' && key))) return;
        key = key || keys.at[e.pos];
        var slip = byKey[key.start] || (byKey[key.start] = { key: key, presses: {}, w: 0 });
        var wrong = slip.presses[press] || (slip.presses[press] = { text: an.presses.typedText[press], events: [], w: 0 });
        wrong.events.push(e);
        slip.w += Math.max(0, e.w - wrong.w);
        wrong.w = Math.max(wrong.w, e.w);
      });
      Object.keys(byKey).forEach(function (start) {
        var slip = byKey[start], share = Math.min(1, slip.w) / slip.w;
        Object.keys(slip.presses).forEach(function (p) {
          var wrong = slip.presses[p];
          recordSlip(an, target, slip.key, wrong, wrong.w * share, meta, canon, confirms);
        });
      });
    }
    // The intended key each typed press began on.
    function pressOwners(an, keys) {
      var first = {};
      an.events.forEach(function (e) {
        var press = an.presses.typed[e.idx];
        if ((e.type === 'none' || e.type === 'sub') && press != null && !(first[press] && first[press].idx <= e.idx)) first[press] = { idx: e.idx, key: keys.at[e.pos] };
      });
      var owner = {};
      Object.keys(first).forEach(function (p) { owner[p] = first[p].key; });
      return owner;
    }

    function recordSlip(an, target, key, wrong, w, meta, canon, confirms) {
      var slip = classify(key, wrong, canon), session = FT.valueOr(meta.session, null);
      var id = [slip.kind, slip.expected, slip.actual].join('\u0000');
      var r = st.slips[id] || (st.slips[id] = { kind: slip.kind, key: key.name, expected: slip.expected, actual: slip.actual, count: 0, evidence: 0, sessions: {}, examples: [] });
      r.count += w;
      if (confirms) {
        r.evidence += w;
        r.sessions[session] = (r.sessions[session] || 0) + w;
      }
      keepExample(r, {
        word: an.P.trim(), context: contextAround(target, key.start, key.chars, key.length),
        corrected: wrong.events.some(function (e) { return e.corrected; }), t: FT.valueOr(meta.t, wrong.events[0].t),
        session: session, exercise: meta.exercise || null,
      });
    }

    // The kind of a wrong press, and the keys it names: a separator slip
    // (a separator intended or typed), a case slip (the intended letters in
    // the wrong case, named as they appear in the target), a symbol slip
    // (punctuation or another non-letter), a letter typed early (FT.align's
    // premature), or a finger confusion: one letter key for another.
    function classify(key, wrong, canon) {
      var typed = Array.from(wrong.text).map(canon).join(''), kind;
      if (/\s/.test(key.chars + typed)) kind = 'separator';
      else if (wrong.events.every(function (e) { return e.type === 'sub' && e.case; })) {
        return { kind: 'case', expected: key.chars, actual: inCaseTyped(key, wrong.events, canon) };
      }
      else if (/[^\p{L}]/u.test(key.chars + typed)) kind = 'symbol';
      else if (wrong.events.every(function (e) { return e.premature; })) kind = 'premature';
      else kind = 'confusion';
      return { kind: kind, expected: key.name, actual: pressName(typed) };
    }
    // The intended letters, each in the case it was typed.
    function inCaseTyped(key, events, canon) {
      var letters = Array.from(key.chars);
      events.forEach(function (e) { letters[e.pos - key.start] = canon(e.actual); });
      return letters.join('');
    }

    function recordSwaps(an, target, meta) {
      an.events.forEach(function (e) { if (e.type === 'transpose' && e.swapStart) recordSwap(an, target, e, meta); });
    }
    function recordSwap(an, target, e, meta) {
      var expected = target[e.pos] + target[e.pos + 1];
      var r = st.swaps[expected] || (st.swaps[expected] = { expected: expected, actual: target[e.pos + 1] + target[e.pos], count: 0, examples: [] });
      r.count += e.w;
      keepExample(r, {
        word: an.P.trim(), context: contextAround(target, e.pos, expected, 2).replace(/ +$/, ''),
        corrected: !!e.corrected, t: FT.valueOr(meta.t, e.t), session: FT.valueOr(meta.session, null), exercise: meta.exercise || null,
      });
    }

    // Swapped letter pairs: count and occurrences of the intended pair.
    function swaps(opts) {
      var minOpp = FT.valueOr(opts && opts.minOpp, MIN_OPPORTUNITIES);
      return Object.keys(st.swaps).map(function (k) {
        var r = st.swaps[k], opp = st.pairOpp[k] || 0;
        return { expected: r.expected, actual: r.actual, count: r.count, opportunities: opp,
          observedRate: opp ? r.count / opp : 0, examples: r.examples.slice().reverse() };
      }).filter(function (r) { return r.opportunities >= minOpp; })
        .sort(function (a, b) { return b.count - a.count || b.observedRate - a.observedRate; });
    }

    // Finger confusions: a letter key typed for another.
    function matrix(opts) { return slipRows('confusion', opts); }
    function confirmedPairs() { return matrix().filter(function (r) { return r.confirmed; }); }
    // Premature slips: a letter of later in the word typed early.
    function premature(opts) { return slipRows('premature', opts); }
    // Slips of capitals, of punctuation and other non-letters, and of the
    // separators: apart from the finger confusions, never confirmed.
    function apart(opts) {
      return ['case', 'symbol', 'separator'].reduce(function (rows, kind) { return rows.concat(slipRows(kind, opts)); }, [])
        .sort(function (a, b) { return b.count - a.count || b.observedRate - a.observedRate; });
    }

    // Rows of slip pairs of one kind, the most likely first: observed and
    // shrunk rates, the base rate, the posterior probability of being above
    // it, and the sessions that saw the pair. The statistics are on the
    // typing that confirms (evidence); the counts shown on all of it.
    function slipRows(kind, opts) {
      var minOpp = FT.valueOr(opts && opts.minOpp, MIN_OPPORTUNITIES);
      var records = Object.keys(st.slips).map(function (k) { return st.slips[k]; }).filter(function (r) { return r.kind === kind; });
      var totalOpp = sum(Object.keys(st.evidenceOpp).map(function (k) { return st.evidenceOpp[k]; }));
      var total = sum(records.map(function (r) { return r.evidence; }));
      var m = totalOpp ? total / (totalOpp * BASE_SPREAD) : 0;
      return records.map(function (r) {
        var opp = st.opp[r.key] || 0, evidenceOpp = st.evidenceOpp[r.key] || 0;
        var alpha = SHRINKAGE * m + r.evidence, beta = SHRINKAGE * (1 - m) + Math.max(0, evidenceOpp - r.evidence);
        var pAbove = m > 0 ? 1 - FT.stats.betaCdf(m, alpha, beta) : 0;
        var sessions = sessionsSeen(r), rate = alpha / (alpha + beta);
        var credible = kind === 'confusion' && pAbove > CONFIRM_P && rate - m >= MIN_EXCESS && rate >= MIN_RATIO * m;
        return {
          kind: kind, expected: r.expected, actual: r.actual, count: r.count, opportunities: opp,
          observedRate: opp ? r.count / opp : 0,
          rate: rate,
          baseRate: m, pAbove: pAbove, sessions: sessions,
          confirmed: credible && sessions >= MIN_SESSIONS,
          examples: r.examples.slice().reverse(),
        };
      }).filter(function (r) { return r.opportunities >= minOpp; })
        .sort(function (a, b) { return b.rate - a.rate; });
    }
    function sessionsSeen(record) {
      return Object.keys(record.sessions).filter(function (s) { return record.sessions[s] >= SESSION_MIN_SLIPS; }).length;
    }
    function sum(xs) { return xs.reduce(function (a, b) { return a + b; }, 0); }

    return { ingest: ingest, matrix: matrix, premature: premature, apart: apart, confirmedPairs: confirmedPairs, swaps: swaps, toJSON: function () { return st; } };
  }

  FT.subs = { create: create, MIN_EXCESS: MIN_EXCESS, MIN_SESSIONS: MIN_SESSIONS };
})(globalThis.FT);
