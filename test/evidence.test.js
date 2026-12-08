'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { near } = require('./helpers/assert');

// Functionality: the measured split of the evidence (FT.evidence). Beside
// what an exercise shows of each context, the evidence keeps the part typed
// in measured words (for the effect measure, the words the trainer did not
// choose), with the same statistics as the model's: keystrokes, errors, and
// the clean log time ratios trimmed per context and exercise.
const FT = load();
const E = FT.evidence;
const cfg = (o = {}) => ({ ...FT.model.DEFAULTS, ...o });

// Timing records of words typed one after the other: [word, source, errors
// at positions, log ratio of every keystroke] each; the trailing space
// belongs to its word.
function typed(words) {
  const records = [];
  let text = '';
  words.forEach(([word, source, { errorsAt = [], logRatio = 0 } = {}]) => {
    Array.from(word + ' ').forEach((ch, pos) => {
      const err = errorsAt.includes(pos) ? 1 : 0;
      records.push({ ch, ctx: text.slice(-3), err, clean: !err, logRatio, word, source, wordInitial: pos === 0 });
      text += ch;
    });
  });
  return records;
}
const measured = (r) => r.source !== 'target';
function ingested(sessions, o) {
  const state = E.emptyState(), c = cfg(o), splits = [];
  sessions.forEach(([session, day, words]) => splits.push(E.ingest(state, typed(words), { session, day, measured }, c)));
  return { state, c, splits };
}

test('an exercise’s keystrokes in measured words are its measured split; the others are typed in chosen words', () => {
  const { splits: [split] } = ingested([[1, 3, [['cat', 'random', { errorsAt: [1] }], ['cat', 'target', { errorsAt: [1] }], ['cat', 'prose']]]]);
  assert.deepEqual(plain(split.measured.ca), [2, 1, 1, 0]);   // the error is not timed
  assert.equal(split.chosen.ca, 1);
});

test('a context that reaches back into a chosen word is not measured; its shorter part is', () => {
  const { splits: [split] } = ingested([[1, 3, [['tin', 'target'], ['at', 'random']]]]);
  assert.equal(split.measured[' a'], undefined);
  assert.equal(split.chosen[' a'], 1);
  assert.deepEqual(plain(split.measured.a), [1, 0, 1, 0]);
});

test('measured time is trimmed per context and exercise, as the model’s (Van Selst & Jolicoeur 1994)', () => {
  const words = Array.from({ length: 12 }, (_, i) => ['ab', 'random', { logRatio: i === 0 ? 3 : 0.01 * i }]);
  const { state, splits: [split] } = ingested([[1, 3, words]]);
  const b = state.contexts.ab.buckets[0];
  assert.equal(split.measured.ab[2], b.latencyCount);
  near(split.measured.ab[3], b.latencySum, 1e-12);
  assert.ok(b.latencyCount < 12);                               // the slow one is trimmed
});

test('the measured split of a window sums the buckets whose day lies in it', () => {
  const { state, c } = ingested([[1, 1, [['cat', 'random'], ['cat', 'target']]], [2, 5, [['cat', 'random', { errorsAt: [1] }], ['cat', 'random']]]]);
  assert.deepEqual(plain(E.measuredWithin(state, 'ca', 1, 5, c)), [2, 1, 1, 0]);
  assert.deepEqual(plain(E.measuredWithin(state, 'ca', 0, 5, c)), [3, 1, 2, 0]);
  assert.deepEqual(plain(E.measuredWithin(state, 'zz', 0, 5, c)), [0, 0, 0, 0]);
});

test('a merged block counts in a window by the day of its last session (design choice)', () => {
  const sessions = [[1, 1, [['cat', 'random']]], [2, 3, [['cat', 'random'], ['cat', 'target']]], [3, 4, [['cat', 'random']]]];
  const { state, c } = ingested(sessions, { exactSessions: 1, block: 2 });
  assert.equal(state.contexts.ca.buckets[0].block, 0);         // sessions 1 and 2, merged
  assert.deepEqual(plain(E.measuredWithin(state, 'ca', 2, 4, c)), [3, 0, 3, 0]);
  assert.deepEqual(plain(E.measuredWithin(state, 'ca', 3, 4, c)), [1, 0, 1, 0]);
});

test('the part typed in chosen words is kept for measuredDays only, as far back as a window reaches', () => {
  const days = FT.model.DEFAULTS.measuredDays;
  assert.equal(days, FT.effect.WAITING_DAYS);
  const { state } = ingested([[1, 1, [['cat', 'target']]], [2, 1 + days, [['dog', 'random']]]]);
  assert.equal(state.contexts.ca.buckets[0].chosen, undefined);
  assert.deepEqual(Object.keys(state.sessionDays), ['2']);
});

test('the measured split survives storage, as a last field only where a bucket has keystrokes in chosen words', () => {
  const { state, c } = ingested([[1, 1, [['cat', 'random'], ['cat', 'target']]], [2, 2, [['dog', 'random']]]]);
  const stored = JSON.parse(JSON.stringify(E.pack(state))), again = E.unpack(stored);
  assert.equal(stored.contexts.ca.b[0].length, 9);
  assert.equal(stored.contexts.do.b[0].length, 8);
  for (const key of ['ca', 'do', ' d']) assert.deepEqual(plain(E.measuredWithin(again, key, 0, 2, c)), plain(E.measuredWithin(state, key, 0, 2, c)), key);
});

test('a bucket typed wholly in chosen words stores its part outside the measured words as 1 (design choice: a smaller profile)', () => {
  const sessions = [[1, 1, [['cat', 'target']]], [2, 2, [['cat', 'target']]], [3, 3, [['cat', 'random']]]];
  const { state, c } = ingested(sessions, { exactSessions: 1, block: 2 });
  const stored = JSON.parse(JSON.stringify(E.pack(state)));
  assert.deepEqual(stored.contexts.ca.b.map((b) => b.length > 8 && b[b.length - 1]), [1, false]);   // a merged block, then session 3
  assert.deepEqual(plain(E.measuredWithin(E.unpack(stored), 'ca', 0, 3, c)), [1, 0, 1, 0]);
});

test('evidence ingested without a measured split keeps none', () => {
  const state = E.emptyState();
  assert.equal(E.ingest(state, typed([['cat', 'target']]), { session: 1, day: 1 }, cfg()), undefined);
  assert.equal(state.contexts.ca.buckets[0].chosen, undefined);
  assert.equal(state.sessionDays, undefined);
});

// Functionality: days of typing (replication by day, user decision of 8
// Dec; recent typing). Each context keeps its recent days' tallies, and the
// past days on which it did worse than its parent that day.
const slipOnA = (word) => [word, 'random', { errorsAt: [1] }];
const CA_SLIPS = [slipOnA('cat'), slipOnA('cat'), slipOnA('cat'), ['bat', 'random'], ['bat', 'random'], ['bat', 'random']];
const BAT_ONLY = [['bat', 'random'], ['bat', 'random'], ['bat', 'random']];
const worseDaysOf = ({ state, c }, key) => plain(E.daysWorse(state, key, c, E.pooledLastDay(state)));

test('a session dated before the latest day joins the latest day, so its deficit is still counted once that day ends', () => {
  const sessions = (days) => days.map((day, i) => [i + 1, day, i % 2 === 0 ? CA_SLIPS : BAT_ONLY]);
  assert.deepEqual(worseDaysOf(ingested(sessions([1, 2, 3, 4])), 'ca'), { errors: 2, latency: 0 });
  assert.deepEqual(worseDaysOf(ingested(sessions([1, 3, 2, 4])), 'ca'), { errors: 2, latency: 0 });
});

// n words "cat", its a slipped in the first `slipped`, every keystroke with
// log ratio logRatio, among 3 clean "bat" at log ratio 0.
const catsAmongBats = (n, { slipped = n, logRatio = 0 } = {}) => [
  ...Array.from({ length: n }, (_, i) => ['cat', 'random', { errorsAt: i < slipped ? [1] : [], logRatio }]),
  ...BAT_ONLY];
// One session a day, the day after them closing the last.
const onDays = (...days) => ingested([...days.map((words, i) => [i + 1, i + 1, words]), [days.length + 1, days.length + 1, BAT_ONLY]]);

test('a day counts towards replication only with at least 3 occurrences of the sequence that day', () => {
  assert.deepEqual(worseDaysOf(onDays(catsAmongBats(2), catsAmongBats(2)), 'ca'), { errors: 0, latency: 0 });
  assert.deepEqual(worseDaysOf(onDays(catsAmongBats(3), catsAmongBats(3)), 'ca'), { errors: 2, latency: 0 });
});

test('a day counts towards replication in time only with at least 3 clean timed keystrokes of the sequence', () => {
  const slow = (slipped) => catsAmongBats(3, { slipped, logRatio: 1 });
  assert.equal(worseDaysOf(onDays(slow(0), slow(0)), 'ca').latency, 2);
  assert.equal(worseDaysOf(onDays(slow(1), slow(1)), 'ca').latency, 0);   // 2 clean, timed
});

test('a single character is compared with all the typing of its day, each keystroke counted once', () => {
  const { state } = ingested([[1, 1, CA_SLIPS]]);
  assert.equal(E.pooledLastDay(state).count, typed(CA_SLIPS).length);
});

// Days of n "cat" each, with recentN 5 on recentDays 2.
const catsOnDays = (...counts) => ingested(counts.map((n, i) => [i + 1, i + 1, catsAmongBats(n)]), { recentN: 5, recentDays: 2 });

test('a context keeps its newest days, as few as hold recentN keystrokes on recentDays days', () => {
  const daysKept = (...counts) => plain(catsOnDays(...counts).state.contexts.ca.days.map((t) => t.count));
  assert.deepEqual(daysKept(3, 3, 3), [3, 3]);
  assert.deepEqual(daysKept(3, 1, 3), [3, 1, 3]);
  assert.deepEqual(daysKept(1, 6, 6), [6, 6]);
});

test('recent typing pools the newest days once they hold recentN keystrokes on recentDays days, and is none before', () => {
  const recent = (...counts) => {
    const { state, c } = catsOnDays(...counts);
    const r = E.recentTyping(state, 'ca', c);
    return r && [r.count, r.errors];
  };
  assert.equal(recent(9), null);          // one day only
  assert.equal(recent(2, 2), null);       // too few keystrokes
  assert.deepEqual(recent(1, 3, 3), [6, 6]);
});

test('a context never worse than its parent on a past day stores no count of such days', () => {
  const { state } = onDays(catsAmongBats(3), catsAmongBats(3));
  const stored = E.pack(state).contexts;
  assert.equal(stored.ba.w, undefined);
  assert.deepEqual(plain(stored.ca.w), [2, 0]);
  assert.deepEqual(plain(E.unpack(plain(E.pack(state))).contexts.ba.worseDays), [0, 0]);
});
