// Evidence per typing context: one bucket per session of what was typed in
// that context (keystrokes, errors, and sums of log interval ratios), merged
// into blocks as the sessions age, weighted for recency and aggregated; and
// the tallies of its recent days, for replication by day.
//
// Context: the 1..MAX_ORDER characters ending at a target character (spaces
// included).
// Recency (design choices): each session bucket is weighted by
//  (a) exposure decay 0.5^(later observations of this context / halfLifeObs),
//      in the spirit of keybr's per-lesson exponential smoothing: recent
//      performance dominates once enough new evidence exists, and a context
//      that is not practised does not decay (time off does not erase mastery);
//  (b) a mild FSRS-shaped power-law decay of age in days (stats.recencyWeight).
(function (FT) {
  'use strict';
  var S = FT.stats;
  var MAX_ORDER = 4;

  // A bucket in memory:
  //   session, day       the session it covers (a merged block: their
  //                      count-weighted means), and its day;
  //   count, errors      keystrokes in the context and their first-attempt errors;
  //   latencyCount, latencySum, latencySquares
  //                      clean intervals, the sum of their log ratios and of
  //                      their squares (sufficient statistics);
  //   distinctWords      the most distinct words seen in one session;
  //   block              absent for one session, else the block it merges
  //                      (a number, or 'C<n>' for a big block);
  //   sessions           a block only: the sessions it merges;
  //   chosen             the measured split (see ingest): [keystrokes,
  //                      errors, clean intervals, sum of their log ratios]
  //                      not in measured words, absent when there are none
  //                      or once older than cfg.measuredDays.
  // Stored form (design choice): buckets as arrays in this order, their log
  // sums to 9 significant digits, far below any decision threshold; a chosen
  // part last, when there is one: 1 for the whole bucket, else its array
  // with its log sum to CHOSEN_DECIMALS places.
  var STORED_FIELDS = ['session', 'day', 'count', 'errors', 'latencyCount', 'latencySum', 'latencySquares', 'distinctWords',
    'block', 'sessions'];
  function sig9(x) { return x === 0 ? 0 : +x.toPrecision(9); }
  var CHOSEN_DECIMALS = 1e4, BLOCK_FIELDS = 10, SESSION_FIELDS = 8;
  // A day's tally (see addToDay), stored as an array in this order.
  var DAY_FIELDS = ['day', 'count', 'errors', 'latencyCount', 'latencySum'];
  function packChosen(b) {
    var ch = b.chosen;
    if (ch[0] === b.count && ch[1] === b.errors && ch[2] === b.latencyCount && ch[3] === b.latencySum) return 1;
    return [ch[0], ch[1], ch[2], Math.round(ch[3] * CHOSEN_DECIMALS) / CHOSEN_DECIMALS];
  }
  function pack(state) {
    var contexts = {};
    Object.keys(state.contexts).forEach(function (k) {
      var c = state.contexts[k];
      contexts[k] = { b: c.buckets.map(function (b) {
        var fields = [b.session, b.day, b.count, b.errors, b.latencyCount, sig9(b.latencySum), sig9(b.latencySquares), b.distinctWords];
        if (b.block != null) fields.push(b.block, b.sessions);
        if (b.chosen) fields.push(packChosen(b));
        return fields;
      }), d: c.days.map(packDay), ex: c.examples, stage: c.stage };
      if (c.worseDays[0] || c.worseDays[1]) contexts[k].w = c.worseDays;
    });
    return Object.assign({}, state, { contexts: contexts, packed: 1 });
  }
  function unpackBucket(fields) {
    var b = {}, stored = fields.length === SESSION_FIELDS + 1 || fields.length === BLOCK_FIELDS + 1 ? fields.slice(0, -1) : fields;
    STORED_FIELDS.forEach(function (f, i) { if (i < stored.length) b[f] = stored[i]; });
    if (stored !== fields) {
      var ch = fields[fields.length - 1];
      b.chosen = ch === 1 ? [b.count, b.errors, b.latencyCount, b.latencySum] : ch;
    }
    return b;
  }
  function packDay(t) { return [t.day, t.count, t.errors, t.latencyCount, sig9(t.latencySum)]; }
  function unpackDay(fields) {
    var t = {};
    DAY_FIELDS.forEach(function (f, i) { t[f] = fields[i]; });
    return t;
  }
  function unpack(stored) {
    if (!stored || !stored.packed) return stored;
    var state = Object.assign({}, stored, { contexts: {} });
    delete state.packed;
    Object.keys(stored.contexts).forEach(function (k) {
      var c = stored.contexts[k];
      state.contexts[k] = { buckets: c.b.map(unpackBucket), days: (c.d || []).map(unpackDay), worseDays: c.w || [0, 0], examples: c.ex, stage: c.stage };
    });
    return state;
  }
  function emptyState() { return { contexts: {}, sessions: 0, lastDay: 0 }; }

  function contextOf(state, key) {
    return state.contexts[key] || (state.contexts[key] = { buckets: [], days: [], worseDays: [0, 0], examples: [], stage: null });
  }

  function contextsOf(rec) {
    var full = (rec.ctx || '') + rec.ch;
    var out = [];
    for (var k = 1; k <= MAX_ORDER && k <= full.length; k++) out.push(full.slice(-k));
    return out;
  }

  // A late key's verdict comes from the latest session with enough presses of it.
  function updateLateKeys(state, late) {
    if (!late) return;
    var lateNow = {};
    late.chars.forEach(function (ch) { lateNow[ch] = true; });
    state.late = state.late || {};
    late.judged.forEach(function (ch) { if (lateNow[ch]) state.late[ch] = true; else delete state.late[ch]; });
  }

  // One session's timing records counted per context; with measured (a
  // predicate on a record), also the keystrokes of each context whose
  // characters all lie in measured records.
  function tally(records, measured) {
    var byContext = {}, span = 0;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      span = measured && measured(r) ? span + 1 : 0;
      if (r.t === null) continue;
      var keys = contextsOf(r), timed = r.clean && r.logRatio != null && isFinite(r.logRatio);
      for (var j = 0; j < keys.length; j++) {
        var counted = byContext[keys[j]] || (byContext[keys[j]] = { count: 0, errors: 0, latencies: [], words: {}, measured: emptyCount() });
        countInto(counted, r, timed);
        if (j < span) countInto(counted.measured, r, timed);
        if (r.word) counted.words[r.word] = true;
      }
    }
    return byContext;
  }
  function emptyCount() { return { count: 0, errors: 0, latencies: [] }; }
  function countInto(counted, r, timed) {
    counted.count++; counted.errors += r.err;
    if (timed) counted.latencies.push(r.logRatio);
  }

  // Outlier trimming per context per session (Van Selst & Jolicoeur 1994)
  // on the ratio scale, then sufficient statistics on the log scale.
  function latencyStats(latencies) {
    var lat = latencies.length >= 4 ? S.vjTrim(latencies.map(Math.exp)).map(Math.log) : latencies;
    var sum = 0, squares = 0;
    for (var q = 0; q < lat.length; q++) { sum += lat[q]; squares += lat[q] * lat[q]; }
    return { count: lat.length, sum: sum, squares: squares };
  }

  // The measured part of a context's tally: [keystrokes, errors, clean
  // intervals, sum of their log ratios], trimmed as the whole is.
  function measuredPart(counted) {
    var lat = latencyStats(counted.measured.latencies);
    return [counted.measured.count, counted.measured.errors, lat.count, lat.sum];
  }
  // day: the session's; tallyDay: the day its tally joins (addToDay).
  function addToContext(c, counted, session, day, tallyDay, cfg, measured) {
    var lat = latencyStats(counted.latencies), words = Object.keys(counted.words);
    addToDay(c, tallyDay, { count: counted.count, errors: counted.errors, latencyCount: lat.count, latencySum: lat.sum }, cfg);
    var last = c.buckets[c.buckets.length - 1];
    if (last && last.session === session && last.block == null) {
      // another exercise of the same session (programme run): one bucket
      last.day = day; last.count += counted.count; last.errors += counted.errors;
      last.latencyCount += lat.count; last.latencySum += lat.sum; last.latencySquares += lat.squares;
      last.distinctWords = Math.max(last.distinctWords, words.length);
    } else {
      c.buckets.push(last = { session: session, day: day, count: counted.count, errors: counted.errors,
        latencyCount: lat.count, latencySum: lat.sum, latencySquares: lat.squares, distinctWords: words.length });
    }
    if (measured) addChosen(last, [counted.count - measured[0], counted.errors - measured[1], lat.count - measured[2], lat.sum - measured[3]]);
    for (var x = 0; x < words.length; x++) {
      var idx = c.examples.indexOf(words[x]);
      if (idx >= 0) c.examples.splice(idx, 1);
      c.examples.push(words[x]);
    }
    if (c.examples.length > cfg.maxExamples) c.examples.splice(0, c.examples.length - cfg.maxExamples);
  }

  // Days of typing: a context keeps the tallies of its recent days, each
  // day's sessions pooled (days: [{ day, count, errors, latencyCount,
  // latencySum }], oldest first), as many as its recent typing needs (see
  // recentTyping). A session dated before the latest day (a change of time
  // zone, merged data) joins the latest day: days only move forward.
  // Replication by day (user decision, 8 Dec): it also keeps the past days
  // on which it did worse than its parent that day (worseDays: [in errors,
  // in time]). A day is settled, and counted there, once a session on a
  // later day comes.
  function addToDay(c, day, sums, cfg) {
    var latest = c.days[c.days.length - 1];
    if (!latest || latest.day < day) c.days.push(latest = { day: day, count: 0, errors: 0, latencyCount: 0, latencySum: 0 });
    addSums(latest, sums);
    while (c.days.length > cfg.recentDays && countOf(c.days.slice(1)) >= cfg.recentN) c.days.shift();
  }
  function countOf(days) { return days.reduce(function (n, t) { return n + t.count; }, 0); }
  // A context's recent typing (design choice, user decision of 8 Dec): its
  // latest days, pooled, from the newest back until they hold at least
  // cfg.recentN keystrokes on at least cfg.recentDays days, whatever the
  // time between them; null until it has typed that much.
  function recentTyping(state, key, cfg) {
    var days = state.contexts[key].days || [];
    if (days.length < cfg.recentDays || countOf(days) < cfg.recentN) return null;
    return days.reduce(addSums, emptySums());
  }
  // A context's tally of the latest day typed (state.lastDay), if it was typed then.
  function lastDayTally(state, key) {
    var days = state.contexts[key].days || [], latest = days[days.length - 1];
    return latest && latest.day === state.lastDay ? latest : null;
  }
  // All typing on the latest day: the single characters' tallies pooled.
  function pooledLastDay(state) {
    var pooled = emptySums();
    Object.keys(state.contexts).forEach(function (k) {
      var t = k.length === 1 && lastDayTally(state, k);
      if (t) addSums(pooled, t);
    });
    return pooled;
  }
  // On how many days a context did worse than its parent that day (the
  // parent's tally without the context's own; all typing for a single
  // character): { errors, latency }, the latest day included. pooled:
  // pooledLastDay(state).
  function daysWorse(state, key, cfg, pooled) {
    var settled = state.contexts[key].worseDays || [0, 0], latest = lastDayTally(state, key);
    var parent = latest && (key.length > 1 ? lastDayTally(state, key.slice(1)) : pooled);
    var d = parent ? deficit(latest, parent, cfg) : { errors: false, latency: false };
    return { errors: settled[0] + d.errors, latency: settled[1] + d.latency };
  }
  function settleLastDay(state, cfg) {
    var pooled = pooledLastDay(state);
    Object.keys(state.contexts).forEach(function (k) {
      var worse = daysWorse(state, k, cfg, pooled);
      state.contexts[k].worseDays = [worse.errors, worse.latency];
    });
  }

  // A bucket's part outside the measured words, summed; none when all of it
  // was measured.
  function addChosen(b, part) {
    if (part.every(function (x) { return x === 0; })) return;
    b.chosen = b.chosen ? b.chosen.map(function (x, i) { return x + part[i]; }) : part;
  }

  // Adds one session's timing records (FT.timing.extract) to the evidence.
  // With meta.measured (a predicate on a record: typed in a measured word),
  // the evidence also keeps its measured split for cfg.measuredDays
  // (measuredWithin), and ingest returns this exercise's: { measured:
  // { context: [keystrokes, errors, clean intervals, sum of their log
  // ratios] }, chosen: { context: keystrokes not in measured words } }.
  function ingest(state, records, meta, cfg) {
    updateLateKeys(state, meta.late);
    if (meta.day > state.lastDay) settleLastDay(state, cfg);
    var byContext = tally(records, meta.measured), split = meta.measured ? { measured: {}, chosen: {} } : undefined;
    var tallyDay = Math.max(meta.day, state.lastDay);
    Object.keys(byContext).forEach(function (key) {
      var counted = byContext[key], measured = split && measuredPart(counted);
      if (split && measured[0]) split.measured[key] = measured;
      if (split && counted.count > counted.measured.count) split.chosen[key] = counted.count - counted.measured.count;
      addToContext(contextOf(state, key), counted, meta.session, meta.day, tallyDay, cfg, measured);
    });
    state.sessions = Math.max(state.sessions, meta.session);
    if (split) (state.sessionDays || (state.sessionDays = {}))[meta.session] = meta.day;
    // every context, typed this session or not, so all sit at the same
    // compaction level and parent and child buckets stay aligned
    Object.keys(state.contexts).forEach(function (k) { compact(state.contexts[k], state.sessions, cfg); });
    state.lastDay = Math.max(state.lastDay, meta.day);
    if (split) forgetChosenBefore(state, state.lastDay - cfg.measuredDays, cfg);
    return split;
  }

  // The day of a bucket's last session (FT.evidence keeps the days of the
  // sessions within cfg.measuredDays), or null when older.
  function lastDayOf(state, b, cfg) {
    if (b.block == null) return b.day;
    var day = state.sessionDays && state.sessionDays[lastSession(b, cfg)];
    return day == null ? null : day;
  }
  // The measured split is kept for the days a window can reach back.
  function forgetChosenBefore(state, oldest, cfg) {
    Object.keys(state.sessionDays).forEach(function (s) { if (state.sessionDays[s] <= oldest) delete state.sessionDays[s]; });
    Object.keys(state.contexts).forEach(function (k) {
      state.contexts[k].buckets.forEach(function (b) {
        var day = lastDayOf(state, b, cfg);
        if (b.chosen && (day == null || day <= oldest)) delete b.chosen;
      });
    });
  }
  // A context's measured split over the buckets whose last day lies in
  // (from, to], a merged block by its last session's day (design choice):
  // [keystrokes, errors, clean intervals, sum of their log ratios]. The
  // window reaches back at most cfg.measuredDays.
  function measuredWithin(state, key, from, to, cfg) {
    var out = [0, 0, 0, 0], c = state.contexts[key];
    (c ? c.buckets : []).forEach(function (b) {
      var day = lastDayOf(state, b, cfg);
      if (day == null || day <= from || day > to) return;
      var chosen = b.chosen || [0, 0, 0, 0];
      out[0] += b.count - chosen[0]; out[1] += b.errors - chosen[1];
      out[2] += b.latencyCount - chosen[2]; out[3] += b.latencySum - chosen[3];
    });
    return out;
  }

  // Buckets older than the newest `exactSessions` sessions are merged into
  // fixed session blocks shared by all contexts, so parent and child buckets
  // stay aligned. A merged bucket takes the count-weighted mean session and
  // day. Every context is compacted at every ingest, so the levels always
  // match. Blocks of `block` sessions; once a whole `bigBlock`-session block
  // is older than `bigAfter` sessions, it is merged into one (block 'C<n>'),
  // so storage stays bounded over years (design choice; such old evidence
  // carries little weight after exposure decay).
  function blockOf(b, session, cfg) {
    if (b.session > session - cfg.exactSessions) return null;
    var big = Math.floor((b.session - 1) / cfg.bigBlock);
    if ((big + 1) * cfg.bigBlock <= session - cfg.bigAfter) return 'C' + big;
    return Math.floor((b.session - 1) / cfg.block);
  }
  function compact(c, session, cfg) {
    var out = [], merging = null, mergingBlock = null;
    for (var i = 0; i < c.buckets.length; i++) {
      var bucket = c.buckets[i], block = blockOf(bucket, session, cfg);
      if (block === null) { if (merging) { out.push(merging); merging = null; } out.push(bucket); continue; }
      if (merging && mergingBlock === block) mergeInto(merging, bucket, block);
      else {
        if (merging) out.push(merging);
        merging = Object.assign({}, bucket, { block: block, sessions: sessionsIn(bucket) }); mergingBlock = block;
      }
    }
    if (merging) out.push(merging);
    c.buckets = out;
  }
  function emptySums() { return { count: 0, errors: 0, latencyCount: 0, latencySum: 0 }; }
  function addSums(sum, b) {
    sum.count += b.count; sum.errors += b.errors; sum.latencyCount += b.latencyCount; sum.latencySum += b.latencySum;
    return sum;
  }
  // Whether a context's tally did worse than the rest of its parent's tally
  // for the same typing: in errors, in time.
  function deficit(b, parent, cfg) {
    var out = { errors: false, latency: false };
    if (b.count < cfg.minDayN) return out;
    var restCount = parent.count - b.count, restErrors = parent.errors - b.errors;
    var restTimed = parent.latencyCount - b.latencyCount, restLatencySum = parent.latencySum - b.latencySum;
    out.errors = restCount > 0 && b.errors / b.count > Math.max(restErrors, 0) / restCount;
    out.latency = b.latencyCount >= cfg.minDayN && restTimed > 0 && b.latencySum / b.latencyCount > restLatencySum / restTimed;
    return out;
  }
  // The sessions a bucket covers.
  function sessionsIn(b) { return b.block != null ? b.sessions : 1; }

  function mergeInto(merged, b, block) {
    var n = merged.count + b.count || 1;
    merged.sessions = sessionsIn(merged) + sessionsIn(b);
    merged.session = (merged.session * merged.count + b.session * b.count) / n; merged.day = (merged.day * merged.count + b.day * b.count) / n;
    merged.count += b.count; merged.errors += b.errors;
    merged.latencyCount += b.latencyCount; merged.latencySum += b.latencySum; merged.latencySquares += b.latencySquares;
    merged.distinctWords = Math.max(merged.distinctWords, b.distinctWords); merged.block = block;
    if (b.chosen) addChosen(merged, b.chosen);
  }

  // The last session a bucket covers: a merged block's copies in different
  // contexts share it, while their mean sessions differ.
  function lastSession(b, cfg) {
    if (typeof b.block === 'string') return (+b.block.slice(1) + 1) * cfg.bigBlock;
    if (b.block != null) return (b.block + 1) * cfg.block;
    return b.session;
  }
  // Weight of evidence in a bucket from the point of view of context c on
  // `day`: exposure decay by c's own later observations, times the
  // FSRS-shaped day decay.
  function weightsFor(c, day, cfg) {
    var buckets = c.buckets;
    return function (b) {
      var later = 0, at = lastSession(b, cfg);
      for (var j = buckets.length - 1; j >= 0 && lastSession(buckets[j], cfg) > at; j--) later += buckets[j].count;
      return Math.pow(0.5, later / cfg.halfLifeObs) * S.recencyWeight(day - b.day, cfg.stabilityDays);
    };
  }

  // Weighted sums of a context's buckets.
  function aggregateWith(c, weight) {
    var sum = { count: 0, errors: 0, latencyCount: 0, latencySum: 0, latencySquares: 0 };
    for (var i = 0; i < c.buckets.length; i++) {
      var b = c.buckets[i], w = weight(b);
      sum.count += w * b.count; sum.errors += w * b.errors;
      sum.latencyCount += w * b.latencyCount; sum.latencySum += w * b.latencySum; sum.latencySquares += w * b.latencySquares;
    }
    return sum;
  }
  function aggregate(c, day, cfg) { return aggregateWith(c, weightsFor(c, day, cfg)); }
  // a without b (an aggregate without the part of it that b covers).
  function minus(a, b) {
    var latencyCount = Math.max(a.latencyCount - b.latencyCount, 0);
    return { count: Math.max(a.count - b.count, 0), errors: Math.max(a.errors - b.errors, 0), latencyCount: latencyCount,
      latencySum: latencyCount > 0 ? a.latencySum - b.latencySum : 0, latencySquares: latencyCount > 0 ? a.latencySquares - b.latencySquares : 0 };
  }

  FT.evidence = { MAX_ORDER: MAX_ORDER, emptyState: emptyState, pack: pack, unpack: unpack, ingest: ingest, measuredWithin: measuredWithin,
    weightsFor: weightsFor, aggregate: aggregate, aggregateWith: aggregateWith, minus: minus,
    pooledLastDay: pooledLastDay, daysWorse: daysWorse, recentTyping: recentTyping, sessionsIn: sessionsIn };
})(globalThis.FT);
