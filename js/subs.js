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
// Rate P(y | x) = count(x->y) / opportunities(x), shrunk toward chance for
// the pair (its independence null, design choice: x's slip rate times y's
// share of all slips) by SHRINKAGE presses (Efron & Morris 1975). Independent
// of FT.model.
// Confirmed pairs: like a sequence (FT.judgement), a pair is confirmed when
// its rate is credibly above chance, P > CONFIRM_P under its beta posterior,
// by enough to matter (the shrunk rate at least MIN_EXCESS above chance and
// MIN_RATIO times it: the design choices that flag a sequence, FT.model's
// minErrAbs and minErrRel), with MIN_SLIPS whole slips, in MIN_SESSIONS
// separate sessions holding SESSION_MIN_SLIPS each (user decision:
// replication; the counts are design choices), and with MIN_OPPORTUNITIES
// presses in typing that confirms (the page shows a pair from as many on
// all typing). Among the pairs that pass, the confirmed are
// a posterior FDR set (FT.stats.posteriorFdrSet) at FDR_Q, on the
// probability of being above chance by enough to matter (design choice).
// Slips typed in speed bursts or in contrast words are counted but are no
// evidence (user decisions).
// Swapped letters (transpositions, Salthouse 1986) are their own kind of slip:
// counted per intended letters over their occurrences in targets, a pair of
// neighbours or two letters with one press between them (FT.align's gap 1,
// design choice), "liv" typed "vil".
(function (FT) {
  'use strict';
  var MAX_EXAMPLES = 20, SHRINKAGE = 50, MIN_OPPORTUNITIES = 30;
  var CONFIRM_P = 0.95, MIN_EXCESS = 0.005, MIN_RATIO = 1.25, FDR_Q = 0.05;
  var MIN_SLIPS = 3, MIN_SESSIONS = 2, SESSION_MIN_SLIPS = 1, EPS = 1e-9;   // EPS: whole slips summed from shares
  function sum(xs) { return xs.reduce(function (a, b) { return a + b; }, 0); }

  // meta.equivalence: FT.text.equivalence, as for the analyses. meta.confirms:
  // false for typing whose slips are counted but confirm nothing (speed
  // bursts, user decision), or whether the word at an index confirms
  // (contrast words do not, user decision).
  function create(state) {
    var st = Object.assign({ opp: {}, evidenceOpp: {}, slips: {}, swaps: {}, pairOpp: {} }, state);

    function ingest(words, meta) {
      meta = meta || {};
      var equivalence = meta.equivalence || FT.text.equivalence(), canon = equivalence.canon, confirmsAt = confirming(meta.confirms);
      for (var i = 0; i < words.length; i++) {
        var an = words[i], confirms = confirmsAt(i);
        var target = Array.from(an.P).map(canon), keys = intendedKeys(target, an.presses.target);
        countOpportunities(target, keys, equivalence, confirms);
        recordSwaps(an, target, meta);
        recordSlips(an, target, keys, meta, canon, confirms);
      }
    }

    function confirming(confirms) {
      return typeof confirms === 'function' ? confirms : function () { return confirms !== false; };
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
    // pair of different neighbouring letters, and each pair of different
    // one-letter presses with one press between them, for a swap.
    function countOpportunities(target, keys, equivalence, confirms) {
      keys.list.forEach(function (k) {
        st.opp[k.name] = (st.opp[k.name] || 0) + 1;
        if (confirms) st.evidenceOpp[k.name] = (st.evidenceOpp[k.name] || 0) + 1;
      });
      var swapOpportunity = function (letters) { st.pairOpp[letters] = (st.pairOpp[letters] || 0) + 1; };
      for (var p = 0; p + 1 < target.length; p++) {
        var pair = target[p] + target[p + 1];
        if (!equivalence.same(target[p], target[p + 1]) && !/\s/.test(pair)) swapOpportunity(pair);
      }
      for (var q = 0; q + 2 < keys.list.length; q++) {
        var a = keys.list[q], between = keys.list[q + 1], b = keys.list[q + 2], around = a.chars + between.chars + b.chars;
        if (a.length === 1 && b.length === 1 && !equivalence.same(a.chars, b.chars) && !/\s/.test(around)) swapOpportunity(around);
      }
    }
    // The letters around position pos, with `marked` in brackets in its place.
    function contextAround(target, pos, marked, length) {
      return target.slice(Math.max(0, pos - 3), pos).join('') + '[' + marked + ']' + target.slice(pos + length, pos + length + 3).join('');
    }
    function keepExample(examples, example) {
      examples.push(example);
      if (examples.length > MAX_EXAMPLES) examples.shift();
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
      if (!slip) return;
      var id = [slip.kind, slip.expected, slip.actual].join('\u0000');
      var r = st.slips[id] || (st.slips[id] = { kind: slip.kind, key: key.name, expected: slip.expected, actual: slip.actual, count: 0, evidence: 0, sessions: {}, examples: [] });
      r.count += w;
      if (confirms) {
        r.evidence += w;
        r.sessions[session] = (r.sessions[session] || 0) + w;
      }
      // The examples of typing that confirms nothing (speed bursts, contrast
      // words) are kept apart: shown, but never the contexts a pair's
      // contrast words come from (FT.contrast), which would feed on themselves.
      keepExample(confirms ? r.examples : (r.examplesApart || (r.examplesApart = [])), {
        word: an.P.trim(), context: contextAround(target, key.start, key.chars, key.length),
        corrected: wrong.events.some(function (e) { return e.corrected; }), t: FT.valueOr(meta.t, wrong.events[0].t),
        session: session, exercise: meta.exercise || null,
      });
    }

    // The kind of a wrong press, and the keys it names: a separator slip
    // (a separator intended or typed), a case slip (the intended letters in
    // the wrong case, named as they appear in the target), a symbol slip
    // (punctuation or another non-letter), a letter typed early (FT.align's
    // premature), or a finger confusion: one letter key for another. A
    // press of the intended key itself, in its case, is none of them: it
    // came around another slip (t, then the th key, for th).
    function classify(key, wrong, canon) {
      var typed = Array.from(wrong.text).map(canon).join(''), kind;
      if (typed === key.chars) return null;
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
      var between = target.slice(e.pos + 1, e.partner).join(''), expected = target[e.pos] + between + target[e.partner];
      var r = st.swaps[expected] || (st.swaps[expected] = { expected: expected, actual: target[e.partner] + between + target[e.pos], count: 0, examples: [] });
      r.count += e.w;
      keepExample(r.examples, {
        word: an.P.trim(), context: contextAround(target, e.pos, expected, e.partner - e.pos + 1).replace(/ +$/, ''),
        corrected: !!e.corrected, t: FT.valueOr(meta.t, e.t), session: FT.valueOr(meta.session, null), exercise: meta.exercise || null,
      });
    }

    // Swapped letters: count and occurrences of the intended letters.
    function swaps(opts) {
      var minOpp = FT.valueOr(opts && opts.minOpp, MIN_OPPORTUNITIES);
      return Object.keys(st.swaps).map(function (k) {
        var r = st.swaps[k], opp = st.pairOpp[k] || 0;
        return { expected: r.expected, actual: r.actual, count: r.count, opportunities: opp,
          observedRate: opp ? r.count / opp : 0, examples: r.examples.slice().reverse() };
      }).filter(function (r) { return r.opportunities >= minOpp; })
        .sort(function (a, b) { return b.count - a.count || b.observedRate - a.observedRate; });
    }

    // Finger confusions: a letter key typed for another, the most likely first.
    function matrix(opts) { return shown(confusionRows(), opts); }
    function confirmedPairs() { return matrix().filter(function (r) { return r.confirmed; }); }
    // Premature slips: a letter of later in the word typed early.
    function premature(opts) { return shown(countRows(['premature']), opts); }
    // Slips of capitals, of punctuation and other non-letters, and of the
    // separators: apart from the finger confusions, never confirmed.
    function apart(opts) { return shown(countRows(['case', 'symbol', 'separator']), opts); }

    function recordsOf(kinds) {
      return Object.keys(st.slips).map(function (k) { return st.slips[k]; }).filter(function (r) { return kinds.indexOf(r.kind) >= 0; });
    }
    function shown(rows, opts) {
      var minOpp = FT.valueOr(opts && opts.minOpp, MIN_OPPORTUNITIES);
      return rows.filter(function (r) { return r.opportunities >= minOpp; });
    }
    // What the page shows of a pair: its counts on all typing.
    function countRow(r) {
      var opp = st.opp[r.key] || 0;
      return { kind: r.kind, expected: r.expected, actual: r.actual, count: r.count, opportunities: opp,
        observedRate: opp ? r.count / opp : 0, examples: shownExamples(r) };
    }
    // All the examples of a pair, the latest first.
    function shownExamples(r) {
      if (!r.examplesApart) return r.examples.slice().reverse();
      return r.examples.concat(r.examplesApart).sort(function (a, b) { return a.t - b.t; }).slice(-MAX_EXAMPLES).reverse();
    }
    function countRows(kinds) {
      return recordsOf(kinds).map(countRow).sort(function (a, b) { return b.count - a.count || b.observedRate - a.observedRate; });
    }

    // Finger confusions with their evidence, ordered by their rate shrunk
    // toward chance for their two keys, and confirmed or not.
    function confusionRows() {
      var records = recordsOf(['confusion']);
      var chanceShown = independenceNull(records, 'count', st.opp), chance = independenceNull(records, 'evidence', st.evidenceOpp);
      var rows = records.map(function (r) {
        var row = countRow(r);
        row.rate = posterior(r.count, row.opportunities, chanceShown(r)).rate;
        row.evidence = evidenceOf(r, chance(r));
        row.confirmed = false;
        return row;
      });
      var candidates = rows.filter(function (row) { return row.evidence.candidate; });
      FT.stats.posteriorFdrSet(candidates.map(function (row) { return row.evidence.pMatters; }), FDR_Q)
        .forEach(function (selected, i) { candidates[i].confirmed = selected; });
      return rows.sort(function (a, b) { return b.rate - a.rate; });
    }

    // Chance for a pair x->y (design choice): x's slip rate times y's share
    // of all slips, the independence expectation of the table of slips
    // (row total x column total / grand total; e.g. Agresti 2013), its
    // diagonal (no slip) left out. x's slip rate is shrunk toward the
    // overall one by SHRINKAGE presses, so a key pressed once that slipped
    // once does not make chance certain.
    function independenceNull(records, field, opps) {
      var byIntended = {}, byTyped = {}, total = 0;
      records.forEach(function (r) {
        byIntended[r.key] = (byIntended[r.key] || 0) + r[field];
        byTyped[r.actual] = (byTyped[r.actual] || 0) + r[field];
        total += r[field];
      });
      var allOpp = sum(Object.keys(opps).map(function (k) { return opps[k]; })), overall = allOpp ? total / allOpp : 0;
      return function (r) {
        var slipRate = ((byIntended[r.key] || 0) + SHRINKAGE * overall) / ((opps[r.key] || 0) + SHRINKAGE);
        return total ? slipRate * (byTyped[r.actual] || 0) / total : 0;
      };
    }
    // The beta posterior of a pair's rate, with a prior of SHRINKAGE presses
    // centred on chance (Efron & Morris 1975). Without chance (no slips of
    // either key), nothing is above it.
    function posterior(count, opp, chance) {
      var alpha = SHRINKAGE * chance + count, beta = SHRINKAGE * (1 - chance) + Math.max(0, opp - count);
      return { rate: alpha / (alpha + beta),
        probabilityAbove: function (x) { return chance > 0 && x < 1 ? 1 - FT.stats.betaCdf(x, alpha, beta) : 0; } };
    }
    // The evidence for a pair, on the typing that confirms: its rate against
    // chance, the probability that it is above chance and above it by enough
    // to matter, the sessions with a whole slip of it, and whether it passes
    // every rule on its own (a candidate for the confirmed set, with
    // MIN_OPPORTUNITIES presses in typing that confirms), and its examples,
    // the latest first.
    function evidenceOf(r, chance) {
      var opportunities = st.evidenceOpp[r.key] || 0, post = posterior(r.evidence, opportunities, chance);
      var matters = Math.max(chance + MIN_EXCESS, MIN_RATIO * chance), sessions = sessionsSeen(r), pAbove = post.probabilityAbove(chance);
      return {
        count: r.evidence, rate: post.rate, chance: chance, pAbove: pAbove, pMatters: post.probabilityAbove(matters), sessions: sessions, examples: r.examples.slice().reverse(),
        candidate: opportunities >= MIN_OPPORTUNITIES && r.evidence >= MIN_SLIPS - EPS && sessions >= MIN_SESSIONS && pAbove > CONFIRM_P && post.rate >= matters,
      };
    }
    function sessionsSeen(record) {
      return Object.keys(record.sessions).filter(function (s) { return record.sessions[s] >= SESSION_MIN_SLIPS - EPS; }).length;
    }

    return { ingest: ingest, matrix: matrix, premature: premature, apart: apart, confirmedPairs: confirmedPairs, swaps: swaps, toJSON: function () { return st; } };
  }

  FT.subs = { create: create, MIN_EXCESS: MIN_EXCESS, MIN_RATIO: MIN_RATIO, MIN_SESSIONS: MIN_SESSIONS, MIN_SLIPS: MIN_SLIPS };
})(globalThis.FT);
