'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { syntheticRecords, ownErrorRates } = require('./helpers/model');
const { near } = require('./helpers/assert');

// Functionality: consolidation and maintenance of trained contexts, in the
// spirit of spaced repetition. weak -> improving -> consolidating (intervals
// growing in calendar days) -> mastered (rare retention checks); failures
// send it back. obs.day is the session's local day (FT.days.number).

const FT = load();
const next = (stage, obs) => plain(FT.stages.next(stage, Object.assign(
  { flagged: false, suspect: false, cleared: false, localN: 0, localWords: 0, day: 10 }, obs)));
const GOOD = { localN: 12, localWords: 4 };
// A context's stages after sessions with each of these observations, in order.
const afterEach = (stage, observations) => observations.map((obs) => (stage = next(stage, obs)));
const after = (stage, observations) => afterEach(stage, observations).pop();
const goodOn = (day) => ({ ...GOOD, day });
// Flagged, and suspected worse in recent typing too: a credible deficit now.
const DEFICIT = { flagged: true, suspect: true };
// Typed this session, its recent typing credibly not worse: shown fixed.
const CLEARED = { cleared: true, localN: 5 };
const sessionsOn = (day, count) => Array(count).fill(goodOn(day));

test('a flagged context becomes weak', () => {
  assert.equal(next(null, { flagged: true }).name, 'weak');
});

test('never-flagged contexts have no stage', () => {
  assert.equal(next(null, GOOD), null);
});

test('a weak context shown fixed starts improving', () => {
  assert.equal(next({ name: 'weak' }, CLEARED).name, 'improving');
});

// Functionality: graduation is never later than before recent typing
// judged it: a weak context no longer flagged nor suspected worse on all
// its typing starts improving, whatever its recent typing shows.
test('a weak context no longer worse on all its typing starts improving, typed this session or not', () => {
  assert.equal(next({ name: 'weak' }, { noLongerWorse: true }).name, 'improving');
  assert.deepEqual(next({ name: 'weak', regressed: true }, { noLongerWorse: true }), { name: 'improving', regressed: true });
});

// Functionality: graduation by recent typing (user decision, 8 Dec), with
// hysteresis (design choice). obs.cleared and obs.suspect judge the recent
// typing when there is enough of it (FT.stages.endSession), so a weak
// context whose old errors still flag it starts improving once its recent
// typing is credibly not worse, in a session that typed it; neither cleared
// nor suspected, it keeps its stage.
test('a weak context still flagged by its old typing starts improving once its recent typing is credibly not worse', () => {
  assert.equal(next({ name: 'weak' }, { ...CLEARED, flagged: true }).name, 'improving');
  assert.deepEqual(next({ name: 'weak', regressed: true }, { ...CLEARED, flagged: true }), { name: 'improving', regressed: true });
  assert.equal(next({ name: 'weak' }, DEFICIT).name, 'weak');
});

test('a weak context neither shown fixed nor suspected keeps its stage', () => {
  assert.equal(next({ name: 'weak' }, { flagged: true, localN: 5 }).name, 'weak');
  assert.equal(next({ name: 'weak' }, { localN: 5 }).name, 'weak');
});

test('a weak context graduates only in a session that typed it', () => {
  assert.equal(next({ name: 'weak' }, { ...CLEARED, localN: 0 }).name, 'weak');
});

test('a context flagged by its old typing alone is not sent back while its recent typing is not suspect', () => {
  assert.equal(next({ name: 'improving' }, { ...goodOn(10), flagged: true }).name, 'consolidating');
  const checked = next({ name: 'consolidating', interval: 1, due: 10 }, { ...goodOn(10), flagged: true });
  assert.deepEqual([checked.name, checked.interval], ['consolidating', 2]);
});

test('improving needs varied good practice before consolidating, first checked the next calendar day', () => {
  assert.equal(next({ name: 'improving' }, { localN: 12, localWords: 1 }).name, 'improving');
  assert.equal(next({ name: 'improving' }, { ...GOOD, suspect: true }).name, 'improving');
  const c = next({ name: 'improving' }, goodOn(10));
  assert.equal(c.name, 'consolidating');
  assert.equal(c.interval, 1);
  assert.equal(c.due, 11);
});

test('sessions on one day are one day of spacing: however many, a context moves at most one step of spacing', () => {
  assert.deepEqual(after({ name: 'improving' }, sessionsOn(10, 16)), next({ name: 'improving' }, goodOn(10)));
  const checked = after({ name: 'consolidating', interval: 1, due: 11 }, sessionsOn(11, 16));
  assert.deepEqual([checked.name, checked.interval, checked.due], ['consolidating', 2, 13]);
});

test('successful checks on separate days double the interval, in days', () => {
  const daily = afterEach({ name: 'consolidating', interval: 1, due: 11 }, Array.from({ length: 30 }, (_, i) => goodOn(11 + i)));
  const checks = daily.filter((s, i) => i === 0 || s.due !== daily[i - 1].due);
  assert.deepEqual(checks.map((s) => s.interval), [2, 4, 8, 16]);
  assert.deepEqual(checks.map((s) => s.due), [13, 17, 25, 41]);
});

test('mastered needs checks passed on at least 2 separate days, the last a week or more after the first', () => {
  const onSchedule = afterEach({ name: 'consolidating', interval: 1, due: 11 }, [11, 13, 17, 25].map(goodOn));
  assert.deepEqual(onSchedule.map((s) => s.name), ['consolidating', 'consolidating', 'consolidating', 'mastered']);
  const weekApart = after({ name: 'consolidating', interval: 1, due: 11 }, [goodOn(11), goodOn(18)]);
  assert.deepEqual([weekApart.name, weekApart.interval], ['mastered', 14]);
  const sixDaysApart = after({ name: 'consolidating', interval: 1, due: 11 }, [goodOn(11), goodOn(17)]);
  assert.equal(sixDaysApart.name, 'consolidating');
});

test('before its due day, a consolidating context is left alone', () => {
  const s = { name: 'consolidating', interval: 4, due: 20 };
  assert.deepEqual(next(s, { ...goodOn(19), suspect: true }), s);
});

test('a failed check on its due day sends it back to improving', () => {
  for (const name of ['consolidating', 'mastered']) {
    const n = next({ name, interval: 4, due: 10 }, { ...goodOn(10), suspect: true });
    assert.deepEqual([n.name, n.regressed], ['improving', true], name);
  }
});

// Functionality: an overdue check counts the real gap (user decision). A
// stage due on `due` after `interval` days was last checked, or started
// consolidating, on due - interval.
test('a check passed after a long absence is next due after twice the days actually elapsed', () => {
  const late = next({ name: 'consolidating', interval: 2, due: 13 }, goodOn(41));
  assert.deepEqual([late.interval, late.due], [60, 101]);
  const lateFirst = next({ name: 'consolidating', interval: 1, due: 11 }, goodOn(20));
  assert.deepEqual([lateFirst.interval, lateFirst.due], [20, 40]);
});

test('a check failed after a long absence still sends it back to improving', () => {
  const n = next({ name: 'consolidating', interval: 2, due: 13 }, { ...goodOn(41), suspect: true });
  assert.deepEqual([n.name, n.regressed], ['improving', true]);
});

test('a credible deficit in recent typing sends any stage back to weak', () => {
  const n = next({ name: 'mastered', interval: 16, due: 40 }, DEFICIT);
  assert.equal(n.name, 'weak');
  assert.equal(n.regressed, true);
});

test('training demand reflects stage and reviews due by day', () => {
  const d = (s, day = 10) => FT.stages.demand(s, day);
  assert.ok(d({ name: 'weak' }) > d({ name: 'improving' }));
  assert.ok(d({ name: 'improving' }) > d({ name: 'consolidating', interval: 2, due: 10 }));
  assert.equal(d({ name: 'consolidating', interval: 2, due: 12 }), 0);
  assert.ok(d({ name: 'mastered', interval: 8, due: 9 }) > 0);
  assert.equal(d(null), 0);
});

// Functionality: the waiting list (FT.effect). A newly confirmed context
// drawn to wait gets no practice for FT.effect.WAITING_DAYS calendar days,
// then joins training as a weak context would.
const waitingFrom = (day) => next(null, { flagged: true, waits: true, day });

test('a newly confirmed context drawn to wait waits, and is never practised while it waits', () => {
  const s = waitingFrom(10);
  assert.equal(s.name, 'waiting');
  assert.equal(s.joins, 10 + FT.effect.WAITING_DAYS);
  assert.equal(FT.stages.demand(s, 50), 0);
});

test('a context not drawn to wait is trained at once', () => {
  assert.equal(next(null, { flagged: true, waits: false, day: 10 }).name, 'weak');
});

test('a waiting context stays waiting until its day, flagged or not', () => {
  const s = waitingFrom(10), lastDay = 10 + FT.effect.WAITING_DAYS - 1;
  assert.deepEqual(next(s, { flagged: true, day: lastDay }), s);
  assert.deepEqual(next(s, { ...GOOD, day: lastDay }), s);
});

test('after its days a waiting context joins training: weak while still flagged, improving once it is not', () => {
  const s = waitingFrom(10), joins = 10 + FT.effect.WAITING_DAYS;
  assert.deepEqual(next(s, { ...DEFICIT, day: joins }), { name: 'weak' });
  assert.deepEqual(next(s, { ...CLEARED, day: joins + 3 }), { name: 'improving' });
});

test('only a newly confirmed context can wait: one already trained goes back to weak', () => {
  assert.equal(next({ name: 'mastered', interval: 16, due: 40 }, { ...DEFICIT, waits: true, day: 10 }).name, 'weak');
});

// Sessions on two days in which rn has more errors than n elsewhere: rn is
// confirmed at the end of the second. endSession's meta: { drawable, waits }.
function confirmedTwice(meta = {}) {
  const m = FT.model.create();
  const recs = [];
  const words = ['turn', 'learn', 'burn', 'corner', 'the', 'and', 'of', 'mind', 'plan', 'cold', 'one', 'hand'];
  for (let i = 0; i < 1200; i++) {
    const w = words[i % words.length];
    let ctx = '';
    for (const ch of w + ' ') {
      const err = ch === 'n' && ctx.endsWith('r') && i % 3 === 0 ? 1 : 0;
      recs.push({ ch, ctx: ctx.slice(-3), err, clean: !err, logRatio: 0, word: w });
      ctx += ch;
    }
  }
  m.ingest(recs.slice(0, recs.length / 2), { session: 1, day: 0 });
  m.endSession({ session: 1, day: 0, ...meta });
  m.ingest(recs.slice(recs.length / 2), { session: 2, day: 1 });
  const changes = m.endSession({ session: 2, day: 1, ...meta });
  return { m, recs, changes };
}
const drawnToWait = (key) => key === 'rn';

test('endSession applies stages using this session\'s own observations', () => {
  const { m, changes } = confirmedTwice();
  assert.equal(m.state().contexts.rn.stage.name, 'weak');
  assert.ok(changes.some((c) => c.key === 'rn' && c.from === null && c.to === 'weak'));
  assert.equal(m.trainingTargets({ day: 1 })[0].key, 'rn');
});

test('a session that may draw (meta.drawable) puts a newly confirmed context on the waiting list when meta.waits draws it', () => {
  const { m, recs, changes } = confirmedTwice({ drawable: true, waits: drawnToWait });
  assert.equal(m.state().contexts.rn.stage.name, 'waiting');
  assert.ok(changes.some((c) => c.key === 'rn' && c.from === null && c.to === 'waiting'));
  assert.ok(m.trainingTargets({ day: 1 }).every((t) => t.key !== 'rn'));
  const joins = 1 + FT.effect.WAITING_DAYS;
  m.ingest(recs, { session: 3, day: joins });
  m.endSession({ session: 3, day: joins, drawable: true, waits: drawnToWait });
  assert.equal(m.state().contexts.rn.stage.name, 'weak');
  assert.equal(m.trainingTargets({ day: joins })[0].key, 'rn');
});

test('a stage change says why the context was confirmed: errors, time or both', () => {
  const { changes } = confirmedTwice();
  assert.deepEqual(plain(changes.find((c) => c.key === 'rn').reasons), ['errors']);
});

test('a session that may not draw trains a newly confirmed context at once, whatever meta.waits says', () => {
  const { m } = confirmedTwice({ drawable: false, waits: drawnToWait });
  assert.equal(m.state().contexts.rn.stage.name, 'weak');
});

// Functionality: training addresses errors before slowness (user decision:
// errors cost this typist the most time). Contexts judged weak (more errors,
// slower or not) come before the others, whatever their priority; within
// each kind, the priority orders them.
const judged = (j) => ({ errorRate: 0.02, parentErrorRate: 0.02, latRel: 1, weak: false, hesitant: false, state: 'ok', ...j });
const weakBy = (errorRel) => judged({ errorRate: 0.02 * errorRel, weak: true, state: 'weak' });
const hesitantBy = (latRel) => judged({ latRel, hesitant: true, state: 'hesitant' });
function targetKeys(judgements) {
  const contexts = {};
  Object.keys(judgements).forEach((k) => { contexts[k] = { buckets: [], examples: [], stage: { name: 'weak' } }; });
  return FT.stages.trainingTargets({ contexts }, { get: (k) => judgements[k] }, { day: 10 }).map((t) => t.key);
}

test('a context with more errors is trained before a slower one with a larger excess', () => {
  assert.deepEqual(plain(targetKeys({ slow: hesitantBy(2.5), errs: weakBy(1.3) })), ['errs', 'slow']);
});

test('within each kind, the priority orders the targets', () => {
  assert.deepEqual(plain(targetKeys({ s1: hesitantBy(1.2), e1: weakBy(1.3), s2: hesitantBy(2), e2: weakBy(3) })), ['e2', 'e1', 's2', 's1']);
});

// Functionality: a review is due by the calendar day (obs.day), never by
// the count of sessions.
test('a review is a training target from its due day, whatever the session count', () => {
  const contexts = { or: { buckets: [], examples: [], stage: { name: 'consolidating', interval: 2, due: 12 } } };
  const targetsOn = (when) => plain(FT.stages.trainingTargets({ contexts }, { get: () => judged() }, when).map((t) => [t.key, t.due]));
  assert.deepEqual(targetsOn({ session: 30, day: 11 }), []);
  assert.deepEqual(targetsOn({ session: 5, day: 12 }), [['or', true]]);
});

// Functionality: graduation by recent typing, end to end (FT.model). Each
// day, one session of ordinary typing with words holding "pois", the first
// `errors` of its `times` with a first-try error on its s, as in the backup
// of 8 Dec (twice its tallies, enough typing to confirm the errors of a
// sequence of 4 letters): errors early, then clean on the last days.
const ORDINARY = ['the', 'and', 'of', 'water', 'people', 'house', 'mind', 'plan', 'cold', 'make', 'noise', 'moist', 'voice', 'point', 'join', 'this', 'his'];
const POIS = ['poison', 'poise', 'poised'];
const POIS_EARLY = [[10, 10], [6, 8], [6, 10], [4, 18], [10, 14], [0, 8]];
const sOfPois = (p) => (ctx, ch) => (ch === 's' && ctx.endsWith('poi') ? { p } : null);
// reload: the model is stored and loaded again after each session.
function poisTyped({ reload = false } = {}) {
  const ordinary = ownErrorRates(FT, 5);
  const typed = (words, count, rule, seed) => syntheticRecords(FT, words, count, rule, seed);
  let session = 0;
  return {
    m: FT.model.create(),
    // One session on day: its [errors, times] of pois among ordinary typing,
    // or among typing with `sloppy` errors on every key.
    type(day, [errors, times], { sloppy } = {}) {
      session++;
      const others = sloppy ? () => ({ p: sloppy }) : ordinary;
      this.m.ingest([...typed(ORDINARY, 300, others, 900 + session), ...typed(POIS, errors, sOfPois(1), 950 + session),
        ...typed(POIS, times - errors, sOfPois(0), 990 + session)], { session, day });
      this.m.endSession({ session, day });
      if (reload) this.m = FT.model.fromJSON(JSON.parse(JSON.stringify(this.m.toJSON())));
      return this.m.state().contexts.pois.stage;
    },
    typeDays(tallies, from = 1) { tallies.forEach((t, i) => this.type(from + i, t)); return this; },
  };
}
const stageOf = (typist) => plain(typist.m.state().contexts.pois.stage);

test('a weak sequence whose last 2 days are clean starts improving, though all its typing is still credibly worse', () => {
  const typist = poisTyped().typeDays([...POIS_EARLY, [0, 15], [0, 17]]);
  assert.ok(typist.m.evaluate({ day: 8 }).get('pois').pWorse > 0.95);
  assert.equal(stageOf(typist).name, 'improving');
});

test('a clean streak on a single day does not graduate a weak sequence', () => {
  const typist = poisTyped().typeDays(POIS_EARLY.slice(0, 3));
  [[0, 9], [0, 8], [0, 8]].forEach((t) => typist.type(4, t));
  assert.equal(stageOf(typist).name, 'weak');
});

test('a sequence graduated by its recent typing is still trained, then checked on its days', () => {
  const typist = poisTyped().typeDays([...POIS_EARLY, [0, 15], [0, 17]]);
  const target = (day) => plain(typist.m.trainingTargets({ day }).find((t) => t.key === 'pois'));
  assert.equal(target(9).stage, 'improving');
  assert.deepEqual(plain(typist.type(9, [0, 15])), { name: 'consolidating', interval: 1, due: 10 });
  assert.deepEqual([target(10).stage, target(10).due], ['consolidating', true]);
  assert.equal(typist.type(10, [0, 15]).interval, 2);
});

test('a new deficit in recent typing sends a graduated sequence back', () => {
  const typist = poisTyped().typeDays([...POIS_EARLY, [0, 15], [0, 17], [4, 12], [5, 12]]);
  assert.deepEqual(stageOf(typist), { name: 'weak', regressed: true });
});

test('the stages rest on the stored evidence alone: stored and loaded after every session, a model reaches the same stages', () => {
  const tallies = [...POIS_EARLY, [0, 8], [0, 8], [0, 8], [0, 15], [0, 15]];   // recent typing over 3 days, then 2
  const stages = (typist) => plain(Object.entries(typist.m.state().contexts).filter(([, c]) => c.stage).map(([k, c]) => [k, c.stage]));
  const straight = poisTyped().typeDays(tallies), reloaded = poisTyped({ reload: true }).typeDays(tallies);
  assert.equal(stageOf(reloaded).name, 'consolidating');
  assert.deepEqual(stages(reloaded), stages(straight));
});

// Functionality: a key the keyboard sends late (FT.keyevents.lateKeys) is
// not judged on its time as a single key, so its time does not keep it in
// training either: only its errors move its stage.
test('a late key in training for its errors leaves it once its errors are clean, whatever the keyboard adds to its time', () => {
  const m = FT.model.create(), late = { chars: ['e'], judged: ['e'] };
  const lateE = (p) => (ctx, ch) => (ch === 'e' ? { log: Math.log(1.6), p } : null);
  const stages = [0.15, 0.15, 0.15, 0.01, 0.01].map((p, i) => {
    m.ingest(syntheticRecords(FT, ORDINARY, 300, lateE(p), 60 + i), { session: i + 1, day: i + 1, late });
    m.endSession({ session: i + 1, day: i + 1 });
    return m.state().contexts.e.stage?.name;
  });
  assert.equal(stages[2], 'weak');
  assert.notEqual(stages[4], 'weak');
});

// Functionality: graduation needs positive evidence (design choice,
// hysteresis). A weak sequence starts improving only when its recent typing
// is credibly not worse (a probability under 0.2 of a deficit of half the
// flag margin), in a session that typed it; it goes back only when its
// recent typing is suspected worse (over 0.8); in between it keeps its
// stage. So a sequence that stays as bad as it was stays in training.
// 40 days of 12 words holding "pois" a day, its s as `rule` says.
function stageChangesOver40Days(rule, seed) {
  const m = FT.model.create(), ordinary = ownErrorRates(FT, 5), stages = [];
  for (let day = 1; day <= 40; day++) {
    m.ingest([...syntheticRecords(FT, ORDINARY, 300, ordinary, seed * 1000 + day), ...syntheticRecords(FT, POIS, 12, rule, seed * 5000 + day)], { session: day, day });
    m.endSession({ session: day, day });
    stages.push(m.state().contexts.pois.stage?.name ?? null);
  }
  return stages.filter((s, i) => i > 0 && s !== stages[i - 1]).length;
}
const sOfPoisAlways = (effect) => (ctx, ch) => (ch === 's' && ctx.endsWith('poi') ? effect : null);

test('a sequence with 15% errors every day stays in training over 40 days', () => {
  for (const seed of [1, 2, 3]) assert.ok(stageChangesOver40Days(sOfPoisAlways({ p: 0.15 }), seed) <= 1, 'seed ' + seed);
});

test('a sequence 25% slower every day stays in training over 40 days', () => {
  for (const seed of [1, 2, 3]) assert.ok(stageChangesOver40Days(sOfPoisAlways({ log: Math.log(1.25) }), seed) <= 1, 'seed ' + seed);
});

// Functionality: one sloppy day is no deficit of one sequence. Recent
// typing is judged against the parent's estimate, which weighs the parent's
// keystrokes as the sequence's own (FT.judgement), so a day sloppy on every
// key raises the parent's estimate too; a check fails only when the
// sequence's own recent typing is suspected worse.
const checkDue = () => poisTyped().typeDays([...POIS_EARLY, [0, 15], [0, 17], [0, 15]]);

test('a check on a day sloppy on every key passes for a sequence as sloppy as the rest', () => {
  const typist = checkDue();
  assert.deepEqual(stageOf(typist), { name: 'consolidating', interval: 1, due: 10 });
  assert.equal(typist.type(10, [6, 15], { sloppy: 0.4 }).name, 'consolidating');
});

test('a check on a day when the sequence alone is sloppy fails', () => {
  const stage = plain(checkDue().type(10, [6, 15]));
  assert.ok(stage.regressed && !['consolidating', 'mastered'].includes(stage.name), JSON.stringify(stage));
});

// Functionality: what the stages read (FT.stages.endSession, from
// FT.judgement's forStages): the probabilities of a deficit of half the
// flag margin, in errors and in time, in the recent typing, or in all the
// typing while there is too little recent typing.
const probs = (errors, time = 0) => ({ errors, time });
const FLAGGED_WEAK = { weak: true, hesitant: false, insufficient: false, redundant: false, state: 'weak' };
// Judged on all its typing as its parent, not flagged: pWorse and pSlower 0.5.
const AS_PARENT = { weak: false, hesitant: false, insufficient: false, redundant: false, state: 'ok',
  errorRate: 0.02, parentErrorRate: 0.02, pWorse: 0.5, latRel: 1, pSlower: 0.5 };
// The stage after a session that typed ab, from `stage`, ab flagged and read so.
// judged: its judgement on all its typing, flagged weak unless given.
function stageAfterReading(view, stage = { name: 'weak' }, judged = FLAGGED_WEAK) {
  const state = { contexts: { ab: { buckets: [{ session: 1, count: 12, distinctWords: 4 }], stage } } };
  FT.stages.endSession(state, { get: () => judged, forStages: () => view }, { session: 1, day: 10 }, FT.model.DEFAULTS);
  return state.contexts.ab.stage.name;
}

test('without enough recent typing, all the typing shows a sequence fixed or suspects it', () => {
  assert.equal(stageAfterReading({ all: probs(0.1), recent: null }), 'improving');
  assert.equal(stageAfterReading({ all: probs(0.5), recent: null }), 'weak');
  assert.equal(stageAfterReading({ all: probs(0.9), recent: null }, { name: 'improving' }), 'weak');
});

test('with enough recent typing, it alone suspects a sequence, and it or all the typing shows each measure fixed', () => {
  assert.equal(stageAfterReading({ all: probs(0.9), recent: probs(0.1) }), 'improving');
  assert.equal(stageAfterReading({ all: probs(0.9), recent: probs(0.1) }, { name: 'improving' }), 'consolidating');
  assert.equal(stageAfterReading({ all: probs(0.1), recent: probs(0.9) }), 'weak');
  assert.equal(stageAfterReading({ all: probs(0.1, 0.1), recent: probs(0.5, 0.1) }), 'improving');
  assert.equal(stageAfterReading({ all: probs(0.1, 0.5), recent: probs(0.1, 0.5) }), 'weak');
});

test('the stages read the probability of more errors, and of more time, by at least half the margin that flags a sequence', () => {
  const typist = poisTyped().typeDays([...POIS_EARLY, [0, 15], [0, 17]]);
  const ev = typist.m.evaluate({ day: 8 }), j = ev.get('pois'), cfg = typist.m.config, kappa = ev.hyper[4].kappa, m = j.parentErrorRate;
  const errorsAbove = ({ count, errors }) => 1 - FT.stats.betaCdf(m + cfg.minErrAbs / 2, kappa * m + errors, kappa * (1 - m) + count - errors);
  const read = ev.forStages('pois');
  near(read.recent.errors, errorsAbove(FT.evidence.recentTyping(typist.m.state(), 'pois', cfg)), 1e-9);
  near(read.all.errors, errorsAbove({ count: j.n, errors: j.errors }), 1e-9);
  near(read.all.time, FT.stats.normCdf((j.mu - j.parentMu - Math.log(1 + (cfg.minLatRel - 1) / 2)) / j.muSd), 1e-9);
});

test('a weak sequence no longer flagged nor suspected on all its typing starts improving, though its recent typing does not show it fixed', () => {
  assert.equal(stageAfterReading({ all: probs(0.5), recent: probs(0.5) }, { name: 'weak' }, AS_PARENT), 'improving');
  const suspectedOnAll = { ...AS_PARENT, state: 'emerging', errorRate: 0.04, pWorse: 0.9 };
  assert.equal(stageAfterReading({ all: probs(0.5), recent: probs(0.5) }, { name: 'weak' }, suspectedOnAll), 'weak');
});

// The rule that graduated a weak sequence before recent typing judged it:
// no longer flagged, nor suspected worse on all its typing (a probability
// over 0.8 of more errors or more time, by at least half the flag margin).
const graduatedBefore = (j, cfg) => !(j.weak || j.hesitant) &&
  !((j.pWorse > 0.8 && j.errorRate - j.parentErrorRate >= cfg.minErrAbs / 2) || (j.pSlower > 0.8 && j.latRel >= 1 + (cfg.minLatRel - 1) / 2));

test('a weak sequence leaves intensive practice no later than it did before recent typing judged it', () => {
  const typist = poisTyped().typeDays(POIS_EARLY);
  let before = null, now = null;
  for (let day = POIS_EARLY.length + 1; day <= POIS_EARLY.length + 12 && before === null; day++) {
    const stage = typist.type(day, [0, 6]).name;
    if (now === null && stage !== 'weak') now = day;
    if (graduatedBefore(typist.m.evaluate({ day }).get('pois'), typist.m.config)) before = day;
  }
  assert.ok(before !== null, 'the rule before graduates it');
  assert.ok(now !== null && now <= before, JSON.stringify({ before, now }));
});
