'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { typist, typedWords, typeCorrectly, correctly, slipOnTh } = require('./helpers/typing');
const { near } = require('./helpers/assert');
const { recurringSlips, finishTyped } = require('./helpers/slips');

// Functionality: a relaxed exercise end to end — words are generated, typed,
// analysed; the model, substitution statistics and difficulty are updated; a
// summary reports overall and unbiased-sample results; and replaying the raw
// sessions rebuilds exactly the same profile.

const FT = load();

// Simulated typist: types each word correctly at 120 ms/key, except (with err)
// substitutes 'n' for 'h' after 't', then corrects it. opts: { err, slipsAfter
// (more letter pairs whose second letter slips so), instant (characters
// whose key comes up at once), effort, type, dt }.
function simulate(trainer, nWords, t0, opts = {}) {
  const type = opts.type || 'relaxed';
  const ex = trainer.newExercise({ type });
  const s = FT.session.create(ex.words.slice(0, nWords));
  const keys = [];
  let t = t0;
  for (const w of s.state().words.slice(0, nWords)) {
    let prev = '';
    for (const ch of w.target + ' ') {
      t += opts.dt || 120;
      if ((opts.err && ch === 'h' && prev === 't') || (opts.slipsAfter || []).includes(prev + ch)) {
        s.input({ kind: 'text', data: ch === 'n' ? 'm' : 'n', t }); t += 150;
        s.input({ kind: 'back', t }); t += 150;
      }
      s.input({ kind: 'text', data: ch, t });
      const hold = opts.instant && opts.instant.includes(ch) ? 0.5 : 150;
      keys.push({ k: 'd', c: 'Key' + ch, t }, { k: 'u', c: 'Key' + ch, t: t + hold });
      prev = ch;
    }
  }
  const words = s.state().words.filter((w) => w.committed);
  return trainer.finish({ type, startedAt: t0, durationMs: t - t0, words, keys, effort: opts.effort ?? null });
}

test('finishing an exercise yields a raw record and a summary', () => {
  const tr = FT.trainer.create({ seed: 1 });
  const { raw, summary } = simulate(tr, 60, Date.UTC(2026, 0, 1));
  assert.equal(raw.type, 'relaxed');
  assert.equal(raw.words.length, 60);
  assert.ok(raw.words.every((w) => w.meta && w.meta.source));
  assert.ok(summary.metrics.wpm > 0);
  assert.ok(summary.metrics.firstAttemptAccuracy === 1);
  assert.ok(summary.random && summary.random.words > 0 && summary.random.words < 60);
  assert.ok(summary.rollover > 0.5); // 150 ms holds vs 120 ms gaps overlap
});

// The start of the i-th exercise when there are three a day, an hour apart,
// from 1 Jan 2026: six of them show a deficit on 2 separate days (replication).
const threeADay = (i) => Date.UTC(2026, 0, 1 + Math.floor(i / 3)) + (i % 3) * 3600e3;

test('weaknesses observed in exercises become training targets in later exercises', () => {
  const tr = FT.trainer.create({ seed: 2 });
  for (let i = 0; i < 6; i++) simulate(tr, 150, threeADay(i), { err: true });
  const tg = tr.targets().map((x) => x.key);
  assert.ok(tg.some((k) => k.endsWith('th')), JSON.stringify(tg.slice(0, 5)));
  const ex = tr.newExercise({ type: 'relaxed' });
  assert.ok(ex.words.some((w) => w.source === 'target' && w.word.includes('th')));
});

test('difficulty decisions appear in the summary', () => {
  const tr = FT.trainer.create({ seed: 3 });
  const first = simulate(tr, 400, Date.UTC(2026, 0, 1)).summary;
  assert.equal(first.difficulty.action, 'wait');
  const { summary } = simulate(tr, 400, Date.UTC(2026, 0, 2));
  assert.equal(summary.difficulty.action, 'advance');
  assert.ok(summary.difficulty.reasons.length);
});

// Functionality: only relaxed practice's unbiased words decide the
// vocabulary; the carriers chosen for training targets never do.
test('slips in target carriers leave the vocabulary evidence untouched', () => {
  const tr = FT.trainer.create({ seed: 31 });
  const ex = tr.newExercise({ type: 'relaxed', pinned: ['ing'] });
  const targets = ex.words.slice(0, 300);
  const script = targets.map((w) => (w.source === 'target' ? 'x<' : '') + w.word + ' ').join('');
  const words = typedWords(FT, targets, script, { at: 100 });
  const { summary } = tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: 60000, words });
  assert.ok(summary.metrics.firstAttemptAccuracy < 0.99);
  const { pool, easiest } = plain(tr.difficulty.state());
  const lessCommon = pool.flatMap((x) => x.vocabulary), [easiestWords, , easiestErrors] = easiest[0];
  const unbiased = targets.filter((w) => w.source === 'random' || w.source === 'frontier').length;
  assert.equal(lessCommon.length + easiestWords, unbiased);
  assert.equal(lessCommon.reduce((n, w) => n + w[2], 0) + easiestErrors, 0);
});

test('rebuilding replays the vocabulary decisions exactly', () => {
  const tr = FT.trainer.create({ seed: 32 });
  const raws = [];
  for (let i = 0; i < 4; i++) raws.push(simulate(tr, 400, Date.UTC(2026, 0, 1) + i * 864e5, { err: i % 2 === 1 }).raw);
  assert.ok(tr.difficulty.state().history.some((h) => h.action !== 'wait'));
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 32 });
  assert.deepEqual(plain(rebuilt.profile().difficulty), plain(tr.profile().difficulty));
});

test('substitutions are recorded with context', () => {
  const tr = FT.trainer.create({ seed: 4 });
  for (let i = 0; i < 4; i++) simulate(tr, 150, Date.UTC(2026, 0, 1) + i * 1e6, { err: true });
  const top = tr.substitutions({ minOpp: 20 })[0];
  assert.equal(top.expected, 'h');
  assert.equal(top.actual, 'n');
});

// An exercise typed by script: e typed as i, and o as u, 10 times in 100,
// among other slips (test/helpers/slips.js).
const typeRecurringSlips = (tr, type, t0) => finishTyped(FT, tr, recurringSlips(), type, t0);

test('the trainer confirms a slip pair once it recurs in a second session', () => {
  const tr = FT.trainer.create({ seed: 4 });
  const confirmed = () => plain(tr.confirmedPairs().map((r) => r.expected + r.actual));
  typeRecurringSlips(tr, 'relaxed', Date.UTC(2026, 0, 1));
  assert.deepEqual(confirmed(), []);
  typeRecurringSlips(tr, 'relaxed', Date.UTC(2026, 0, 2));
  assert.deepEqual(confirmed(), ['ei', 'ou']);
});

// Functionality: the waiting list and the effect measure (FT.effect), fed by
// the trainer as it learns.
const itemOf = FT.effect.itemKey;
// 'an' waits and 'th' is trained (FT.effect.waits).
function trainedWithSlips(seed) {
  const tr = FT.trainer.create({ seed });
  const raws = [];
  for (let i = 0; i < 6; i++) raws.push(simulate(tr, 150, threeADay(i), { err: true, slipsAfter: ['an'] }).raw);
  return { tr, raws, staged: Object.entries(tr.model.state().contexts).filter(([, c]) => c.stage) };
}

test('a newly confirmed sequence is trained at once or waits, as the waiting list draws it, and a waiting one is never a target', () => {
  const { tr, staged } = trainedWithSlips(2);
  const waiting = staged.filter(([, c]) => c.stage.name === 'waiting').map(([k]) => k);
  assert.ok(waiting.length > 0 && waiting.length < staged.length, JSON.stringify(staged.map(([k, c]) => [k, c.stage.name])));
  staged.forEach(([k, c]) => assert.equal(c.stage.name === 'waiting', FT.effect.waits(itemOf.sequence(k)), k));
  assert.ok(tr.targets().every((t) => !waiting.includes(t.key)));
});

test('every sequence that gets a stage is enrolled for the effect measure on the day it was confirmed', () => {
  const { tr, staged } = trainedWithSlips(2), items = tr.profile().effect.items;
  assert.ok(staged.length > 0);
  staged.forEach(([k]) => assert.equal(items[itemOf.sequence(k)].day, FT.days.number(threeADay(3)), k));   // confirmed on the second day
});

test('an enrolled sequence keeps why it was confirmed: errors, time or both, as weak and hesitant ones are both trained', () => {
  const tr = FT.trainer.create({ seed: 2 }), changes = [];
  for (let i = 0; i < 6; i++) changes.push(...simulate(tr, 150, threeADay(i), { err: true, slipsAfter: ['an'] }).summary.stageChanges);
  const items = tr.profile().effect.items, enrolled = changes.filter((c) => !c.from);
  assert.ok(enrolled.length > 0);
  enrolled.forEach((c) => assert.deepEqual(plain(items[itemOf.sequence(c.key)].reasons), plain(c.reasons), c.key));
});

// Only exercises stamped with the waiting list (record) may draw for it or
// enrol an item, so what was in training before it keeps training.
const unstamped = (raw) => { const r = JSON.parse(JSON.stringify(raw)); delete r.waitingList; return r; };
const stagesOf = (tr) => Object.entries(tr.model.state().contexts).filter(([, c]) => c.stage).map(([k, c]) => [k, c.stage.name]);

test('each new exercise is stamped with the waiting list it may draw for', () => {
  const { raws } = trainedWithSlips(2);
  assert.equal(FT.effect.WAITING_LIST, 2);
  raws.forEach((r) => assert.equal(r.waitingList, FT.effect.WAITING_LIST));
});

test('a rebuild of exercises without the stamp puts nothing on the waiting list and enrols nothing', () => {
  const { raws } = trainedWithSlips(2);
  const rebuilt = FT.trainer.rebuild(raws.map(unstamped), { seed: 2 }), stages = stagesOf(rebuilt);
  assert.ok(stages.length > 0 && stages.every(([, name]) => name !== 'waiting'), JSON.stringify(stages));
  assert.deepEqual(plain(rebuilt.profile().effect.items), {});
});

test('a sequence seen before the stamp and confirmed after it is drawn and enrolled', () => {
  const { raws } = trainedWithSlips(2);
  const rebuilt = FT.trainer.rebuild([unstamped(raws[0]), ...raws.slice(1)], { seed: 2 });
  const items = rebuilt.profile().effect.items, stages = stagesOf(rebuilt);
  assert.ok(stages.some(([, name]) => name === 'waiting'), JSON.stringify(stages));
  stages.forEach(([k, name]) => assert.equal(items[itemOf.sequence(k)].waits, name === 'waiting', k));
});

test('a confirmed slip pair is enrolled once, on the day it was confirmed, waiting as the waiting list draws it', () => {
  const tr = FT.trainer.create({ seed: 4 });
  [1, 2, 3].forEach((d) => typeRecurringSlips(tr, 'relaxed', Date.UTC(2026, 0, d)));
  const items = tr.profile().effect.items;
  for (const key of [itemOf.pair('e', 'i'), itemOf.pair('o', 'u')]) {
    assert.equal(items[key].day, FT.days.number(Date.UTC(2026, 0, 2)), key);
    assert.equal(items[key].waits, FT.effect.waits(key), key);
  }
});

// Three days of e typed as i and o as u, confirmed on the second, each
// exercise stamped with the waiting list given for its day.
// meta: what each word was chosen for, if anything.
function pairsStamped(waitingLists, meta = null) {
  const tr = FT.trainer.create({ seed: 4 });
  const raws = [1, 2, 3].map((d) => finishTyped(FT, tr, recurringSlips(), 'relaxed', Date.UTC(2026, 0, d), meta).raw);
  return FT.trainer.rebuild(raws.map((r, i) => ({ ...r, waitingList: waitingLists[i] })), { seed: 4, now: () => Date.UTC(2026, 0, 4) });
}
const BEFORE_PAIRS = FT.effect.JOINED.pair - 1, EI_OU = [itemOf.pair('e', 'i'), itemOf.pair('o', 'u')];
const named = (rows) => plain(rows.map((r) => r.expected + r.actual)).filter((name) => name === 'ei' || name === 'ou');

test('slip pairs confirmed before they joined the waiting list train, outside the comparison, and a later stamped exercise draws none of them', () => {
  const rebuilt = pairsStamped([BEFORE_PAIRS, BEFORE_PAIRS, FT.effect.JOINED.pair]);
  assert.deepEqual(named(rebuilt.confirmedPairs()), ['ei', 'ou']);
  EI_OU.forEach((key) => assert.equal(rebuilt.profile().effect.items[key], undefined, key));
  assert.deepEqual(named(rebuilt.contrastPairs()), ['ei', 'ou']);
});

test('slip pairs first confirmed by an exercise stamped with the waiting list are drawn, on the day of their confirmation', () => {
  const items = pairsStamped([BEFORE_PAIRS, FT.effect.JOINED.pair, FT.effect.JOINED.pair]).profile().effect.items;
  EI_OU.forEach((key) => assert.deepEqual([items[key].day, items[key].waits], [FT.days.number(Date.UTC(2026, 0, 2)), FT.effect.waits(key)], key));
});

test('the exercise that confirms a slip pair counts among its days before, not after', () => {
  const items = pairsStamped([BEFORE_PAIRS, FT.effect.JOINED.pair, FT.effect.JOINED.pair], { source: 'frontier' }).profile().effect.items;
  const { before, after } = items[itemOf.pair('e', 'i')];   // confirmed on day 2; the same typing on days 1, 2 and 3
  assert.ok(after[0] > 0 && after[1] > 0, JSON.stringify(after));
  assert.deepEqual(plain(before), plain(after.map((x) => 2 * x)));
});

test('a sequence’s days before are what the evidence measured of it in the two weeks up to and with its confirmation', () => {
  const tr = FT.trainer.create({ seed: 2 });
  let checked = 0;
  for (let i = 0; i < 6; i++) {
    const t0 = Date.UTC(2026, 0, 1 + i), day = FT.days.number(t0);
    simulate(tr, 150, t0, { err: true, slipsAfter: ['an'] }).summary.stageChanges.filter((c) => !c.from).forEach((c) => {
      const measured = plain(tr.model.measuredWithin(c.key, day - FT.effect.WAITING_DAYS, day));
      plain(tr.profile().effect.items[itemOf.sequence(c.key)].before).forEach((x, k) => near(x, measured[k], 1e-4));
      checked++;
    });
  }
  assert.ok(checked > 0);
});

// The same exercise again, later, with every word from `source`.
function againFrom(raw, source, hours) {
  const again = JSON.parse(JSON.stringify(raw));
  again.id += '-' + source; again.startedAt += hours * 3600e3;
  again.words.forEach((w) => { w.meta = source === 'target' ? { source, target: 'xyz' } : { source }; });
  return again;
}

test('words chosen for a target never reach an item’s measure, only its practice; measured words do', () => {
  const { tr, raws } = trainedWithSlips(2), text = raws[5].words.map((w) => w.target).join(' ');
  const [id, item] = Object.entries(tr.profile().effect.items).find(([, i]) => i.kind === 'sequence' && text.includes(i.key));
  const now = () => plain(tr.profile().effect.items[id]);
  const before = now();
  tr.process(againFrom(raws[5], 'target', 1));
  assert.deepEqual(now().after, before.after, item.key);
  assert.ok(now().practice > (before.practice || 0), item.key);
  tr.process(againFrom(raws[5], 'random', 2));
  assert.ok(now().after[0] > before.after[0], item.key);
});

test('the trainer reports the effect measure for today', () => {
  const { tr } = trainedWithSlips(2), report = tr.effect();
  assert.equal(report.items.trained + report.items.waiting, Object.keys(tr.profile().effect.items).length);
  assert.deepEqual(plain(report.measures.map((m) => m.measure)), ['errors', 'time', 'slips']);
});

test('a rebuild reproduces the waiting list and the effect measure exactly', () => {
  const { tr, raws } = trainedWithSlips(2);
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 2 });
  assert.deepEqual(plain(rebuilt.profile().effect), plain(tr.profile().effect));
  assert.deepEqual(plain(rebuilt.profile().model), plain(tr.profile().model));
});

// Functionality: consolidation counts calendar days (FT.stages), not
// exercises. th is confirmed with more errors in four exercises over 2 days
// and typed correctly the day after, so its recent typing, over 2 days, is
// clean from the next day (FT.evidence.recentTyping); there, from
// RECOVERY_START, it is typed correctly in 16 more, each started at
// startOf(i). The trainer's clock (now) follows the exercises.
const CONFIRMED_START = new Date(2026, 0, 4, 9).getTime(), RECOVERY_START = FT.days.add(CONFIRMED_START, 3);
function recovering(startOf) {
  let now = CONFIRMED_START;
  const tr = FT.trainer.create({ seed: 2, now: () => now }), raws = [], stages = [];
  const exercise = (t, opts) => { now = t; raws.push(simulate(tr, 150, t, opts).raw); };
  for (let i = 0; i < 4; i++) exercise(FT.days.add(CONFIRMED_START, Math.floor(i / 2)) + (i % 2) * 600e3, { err: true });
  exercise(FT.days.add(CONFIRMED_START, 2));
  for (let i = 0; i < 16; i++) { exercise(startOf(i)); stages.push(plain(tr.model.state().contexts.th.stage)); }
  return { tr, raws, stages, now: () => now };
}
const sameDay = (i) => RECOVERY_START + 3 * 3600e3 + i * 600e3;
let spread;
const recoveringDayAfterDay = () => spread || (spread = recovering((i) => FT.days.add(RECOVERY_START, 1 + i)));

test('many exercises on one day move a recovering sequence at most one step of spacing, and never to mastered', () => {
  const { stages } = recovering(sameDay), last = stages[stages.length - 1];
  assert.deepEqual([last.name, last.interval, last.due], ['consolidating', 1, FT.days.number(RECOVERY_START) + 1]);
  assert.ok(stages.every((s) => s.name !== 'mastered' && !(s.interval > 1)), JSON.stringify(stages));
});

test('the same exercises spread over separate days advance its checks', () => {
  const { stages } = recoveringDayAfterDay();
  assert.ok(stages.some((s) => s.interval >= 4), JSON.stringify(stages));
});

test('a rebuild gives the same stages, due days included, whenever it is rebuilt', () => {
  const { tr, raws, now } = recoveringDayAfterDay();
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 2, now: () => FT.days.add(now(), 30) });
  assert.deepEqual(plain(rebuilt.profile().model), plain(tr.profile().model));
});

test('slips typed in speed bursts are counted, but confirm no slip pair', () => {
  const tr = FT.trainer.create({ seed: 4 });
  for (const day of [1, 2]) {   // a relaxed exercise starts each session
    simulate(tr, 50, Date.UTC(2026, 0, day));
    typeRecurringSlips(tr, 'bursts', Date.UTC(2026, 0, day, 1));
  }
  assert.equal(tr.substitutions().find((r) => r.expected + r.actual === 'ei').count, 20);
  assert.deepEqual(plain(tr.confirmedPairs()), []);
});

test('slips typed in contrast words are counted, but confirm no slip pair', () => {
  const tr = FT.trainer.create({ seed: 4 }), contrast = { source: 'target', contrast: { intended: 'e', typed: 'i' } };
  for (const day of [1, 2]) finishTyped(FT, tr, recurringSlips(), 'targeted', Date.UTC(2026, 0, day), contrast);
  assert.equal(tr.substitutions().find((r) => r.expected + r.actual === 'ei').count, 20);
  assert.deepEqual(plain(tr.confirmedPairs()), []);
});

test('the trainer reports premature slips apart', () => {
  const tr = FT.trainer.create({ seed: 4 });
  const s = FT.session.create(['sun', 'sun']);
  const t = typist(s, { at: 120, dt: 120 }).type('n<sun sun ').t;
  tr.finish({ type: 'relaxed', startedAt: 0, durationMs: t, words: s.state().words.filter((w) => w.committed), keys: [] });
  assert.deepEqual(plain(tr.prematureSlips({ minOpp: 1 }).map((r) => [r.expected, r.actual, r.count])), [['s', 'n', 1]]);
  assert.equal(tr.substitutions({ minOpp: 1 }).length, 0);
});

test('replaying raw sessions rebuilds the same profile', () => {
  const tr = FT.trainer.create({ seed: 5 });
  const raws = [];
  for (let i = 0; i < 3; i++) raws.push(simulate(tr, 120, Date.UTC(2026, 0, 1) + i * 864e5, { err: i === 1 }).raw);
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 5 });
  assert.deepEqual(plain(rebuilt.profile().model), plain(tr.profile().model));
  assert.deepEqual(plain(rebuilt.profile().difficulty.frontier), plain(tr.profile().difficulty.frontier));
});

test('a profile survives serialisation', () => {
  const tr = FT.trainer.create({ seed: 6 });
  simulate(tr, 100, Date.UTC(2026, 0, 1), { err: true });
  const tr2 = FT.trainer.create({ seed: 6, profile: JSON.parse(JSON.stringify(tr.profile())) });
  assert.deepEqual(plain(tr2.profile()), plain(tr.profile()));
});

test('a pinned-sequence exercise focuses on that sequence and does not move difficulty', () => {
  const tr = FT.trainer.create({ seed: 7 });
  const ex = tr.newExercise({ type: 'targeted', pinned: ['ing'] });
  const share = ex.words.filter((w) => w.target === 'ing').length / ex.words.length;
  assert.ok(share > 0.35, String(share));
  assert.ok(ex.words.every((w) => w.target == null || w.target === 'ing'));
  const { words, t } = typeCorrectly(FT, ex.words.slice(0, 160));
  const { summary } = tr.finish({ type: 'targeted', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words });
  assert.equal(summary.difficulty, null);
  assert.equal(tr.difficulty.state().frontier, 200);
});

test('profiles built by an older model version are rebuilt from raw sessions', () => {
  const fresh = FT.trainer.create({ seed: 8 }).profile();
  assert.equal(FT.trainer.needsRebuild(fresh), false);
  assert.equal(FT.trainer.needsRebuild(Object.assign({}, fresh, { modelVersion: undefined })), true);
  assert.equal(FT.trainer.needsRebuild(Object.assign({}, fresh, { modelVersion: FT.MODEL_VERSION - 1 })), true);
  assert.equal(FT.trainer.needsRebuild(null), false);
});

test('rebuild does not depend on the current accent setting: each raw session keeps its own', () => {
  const tr = FT.trainer.create({ seed: 12, settings: { accents: true } });
  const text = { id: 't', words: Array.from({ length: 40 }, (_, i) => (i % 2 ? 'café' : 'word')), pos: 0 };
  const ex = tr.newExercise({ type: 'prose', text });
  const s = FT.session.create(ex.words.slice(0, 30));
  let t = 0;
  for (const w of s.state().words.slice(0, 30)) for (const ch of w.target.replace('é', 'e') + ' ') s.input({ kind: 'text', data: ch, t: (t += 100) });
  const { raw, summary } = tr.finish({ type: 'prose', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words: s.state().words.filter((w) => w.committed), text: { id: 't', from: 0 } });
  assert.equal(summary.metrics.firstAttemptAccuracy, 1);
  assert.equal(raw.accents, true);
  const rebuilt = FT.trainer.rebuild([JSON.parse(JSON.stringify(raw))], { seed: 12, settings: { accents: false } });
  assert.equal(rebuilt.history()[0].firstAttemptAccuracy, 1);
});

test('a fixed vocabulary level survives a rebuild', () => {
  const tr = FT.trainer.create({ seed: 14 });
  tr.difficulty.override(2000);
  const ex = tr.newExercise({ type: 'relaxed' });
  const { words, t } = typeCorrectly(FT, ex.words.slice(0, 60));
  const { raw } = tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words });
  const rebuilt = FT.trainer.rebuild([raw], { seed: 14, previous: tr.profile() });
  assert.equal(rebuilt.difficulty.state().manual, true);
  assert.equal(rebuilt.difficulty.state().frontier, 2000);
});

// A programme run (or a standalone exercise) is one session for the
// sequence statistics: replication needs two runs, not two exercises.
function sloppyTh(tr, type, run, t0) {
  const s = FT.session.create(tr.newExercise({ type, run }).words.slice(0, 220));
  const t = typist(s, { at: t0 + 120, dt: 120 }).type(slipOnTh(correctly(s.state().words))).t;
  return tr.finish({ type, run, startedAt: t0, durationMs: t - t0, words: s.state().words.filter((w) => w.committed) });
}

test('exercises of one programme run count as one session', () => {
  const tr = FT.trainer.create({ seed: 15 });
  const day = Date.UTC(2026, 0, 1);
  sloppyTh(tr, 'warmup', 'run1', day);
  sloppyTh(tr, 'relaxed', 'run1', day + 6e5);
  const th = tr.evaluate().get('th');
  assert.equal(th.state, 'emerging');          // one run is one session: not yet confirmed
  const { raw } = sloppyTh(tr, 'relaxed', 'run2', day + 864e5);
  assert.equal(raw.run, 'run2');
  assert.equal(tr.evaluate().get('th').state, 'weak');
});

test('speed bursts do not advance the session clock', () => {
  const tr = FT.trainer.create({ seed: 16 });
  const before = tr.profile().sessionCount;
  const { words, t } = typeCorrectly(FT, tr.newExercise({ type: 'bursts' }).words.slice(0, 30), { dt: 80 });
  tr.finish({ type: 'bursts', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words, rounds: [{ start: 0, end: t }] });
  assert.equal(tr.profile().sessionCount, before);
});

test('replaying a mixed programme rebuilds exactly the same profile', () => {
  const tr = FT.trainer.create({ seed: 17 });
  const text = { id: 'book', words: Array.from({ length: 400 }, (_, i) => ['The', 'cat’s', 'well—known', 'café.'][i % 4]), pos: 0 };
  const raws = [];
  let t0 = Date.UTC(2026, 0, 1);
  for (const run of ['r1', 'r2']) {
    for (const type of ['warmup', 'relaxed', 'bursts', 'prose', 'targeted', 'benchmark']) {
      const ex = tr.newExercise({ type, run, text });
      const s = FT.session.create(ex.words.slice(0, 60));
      let t = t0;
      for (const w of s.state().words.slice(0, 60)) {
        for (const ch of w.target + ' ') {
          if (ch === 'e' && t % 7 === 0) { s.input({ kind: 'text', data: 'r', t: (t += 90) }); s.input({ kind: 'back', t: (t += 90) }); }
          s.input({ kind: 'text', data: ch, t: (t += 110 + (t % 37)) });
        }
      }
      const words = s.state().words.filter((w) => w.committed);
      const input = { type, run, startedAt: t0, durationMs: t - t0, words, effort: 2 };
      if (type === 'bursts') input.rounds = [{ start: t0, end: t0 + (t - t0) / 2 }, { start: t0 + (t - t0) / 2, end: t }];
      if (type === 'prose') { input.text = { id: 'book', from: text.pos }; }
      if (type === 'benchmark') { input.set = 'set-' + run; input.planMs = t - t0; }
      const { raw } = tr.finish(input);
      if (type === 'prose') text.pos = raw.text.to;
      raws.push(JSON.parse(JSON.stringify(raw)));
      t0 += 3600e3;
    }
    t0 += 864e5;
  }
  const rebuilt = FT.trainer.rebuild(raws, { seed: 17 });
  assert.deepEqual(plain(rebuilt.profile()), plain(tr.profile()));
});

test('history entries carry common-pair timing and the word-start penalty', () => {
  const tr = FT.trainer.create({ seed: 18 });
  const ex = tr.newExercise({ type: 'relaxed' });
  const s = FT.session.create(ex.words.slice(0, 150));
  let t = 0;
  for (const w of s.state().words.slice(0, 150)) for (const [k, ch] of Array.from(w.target + ' ').entries()) s.input({ kind: 'text', data: ch, t: (t += k === 0 ? 300 : 100) });
  tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words: s.state().words.filter((w) => w.committed) });
  const h = tr.history()[0];
  assert.equal(h.commonPairMs, 100);
  assert.equal(h.wordStartMs, 200);
});

// The words chosen to practise something (targets, contrast words) have
// their own mix of pairs, so common-pair timing comes from the words the
// trainer did not choose for a target (FT.effect's measured words).
test('common-pair timing is measured in the words not chosen for a target', () => {
  const tr = FT.trainer.create({ seed: 18 });
  const words = ['then', 'there', 'other', 'these', 'here', 'where', 'into', 'ring', 'tone', 'rather'];
  const items = Array.from({ length: 60 }, (_, i) => ({ word: words[i % words.length], source: i % 2 ? 'target' : 'random' }));
  const s = FT.session.create(items);
  let t = 0;
  for (const w of s.state().words) for (const ch of Array.from(w.target + ' ')) s.input({ kind: 'text', data: ch, t: (t += w.meta.source === 'target' ? 200 : 100) });
  tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words: s.state().words.filter((w) => w.committed) });
  assert.equal(tr.history()[0].commonPairMs, 100);
});

test('exercises record per-key statistics with the multi-letter keys they were typed with', () => {
  const tr = FT.trainer.create({ seed: 19, settings: { macros: ['th'] } });
  const s = FT.session.create(['the', 'then', 'art']);
  const t = typist(s, { at: 100 }).type('the tgen art ').t;
  const { summary } = tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words: s.state().words.filter((w) => w.committed) });
  assert.deepEqual(plain(summary.keyStats.keys.th), [2, 1]);
  assert.deepEqual(plain(tr.history()[0].keyPresses.th), [2, 1]);
  assert.deepEqual(plain(tr.history()[0].wrongPressLandings), { g: 1 });
});

test('key statistics add up across history', () => {
  const total = plain(FT.progress.sumKeys([{ keyPresses: { a: [2, 1] }, wrongPressLandings: { x: 1 } }, { keyPresses: { a: [3, 0], b: [1, 1] } }, {}]));
  assert.deepEqual(total, { keys: { a: [5, 1], b: [1, 1] }, land: { x: 1 } });
});

test('an exercise counts a wrong th press as one error (multi-letter keys of the session)', () => {
  const tr = FT.trainer.create({ seed: 23, settings: { macros: ['th'] } });
  const s = FT.session.create(['you', 'are']);
  const t = typist(s, { at: 100 }).type('[th]ou are ').t;   // the th key, where y was meant
  const { summary } = tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words: s.state().words.filter((w) => w.committed) });
  const m = summary.metrics;
  near(m.chars * (1 - m.firstAttemptAccuracy), 1, 1e-9, String(m.firstAttemptAccuracy));
});

// Functionality: keys the keyboard sends late reach the model (their
// single-key speed is not judged) and are left out of the rollover measure.
test('late keys found in the key log reach the model and leave the rollover measure', () => {
  const tr = FT.trainer.create({ seed: 3 });
  const { raw, summary } = simulate(tr, 80, Date.UTC(2026, 0, 1), { instant: ['e'] });
  assert.deepEqual(plain(summary.lateKeys), ['e']);
  assert.deepEqual(plain(tr.evaluate().late), ['e']);
  const without = FT.keyevents.rollover(raw.keys.filter((k) => k.c !== 'Keye'));
  assert.equal(summary.rollover, without);
  const re = FT.trainer.rebuild([raw]);
  assert.deepEqual(plain(re.evaluate().late), ['e']);
});

test('the trainer reports swapped letter pairs from its exercises', () => {
  const tr = FT.trainer.create({ seed: 4 });
  const s = FT.session.create(['people', 'people']);
  const t = typist(s, { at: 120, dt: 120 }).type('poe<<eople people ').t;
  tr.finish({ type: 'relaxed', startedAt: 0, durationMs: t, words: s.state().words.filter((w) => w.committed), keys: [] });
  const sw = tr.swaps({ minOpp: 1 });
  assert.equal(sw[0].expected, 'eo');
  assert.equal(sw[0].count, 1);
});

// Functionality: timestamps are stored at 0.01 ms (design choice: below the
// browsers' own timer coarsening), so stored sessions encode exactly.
test('finishing an exercise rounds its timestamps to 0.01 ms without touching the input', () => {
  const tr = FT.trainer.create({ seed: 5 });
  const stream = [{ k: 'c', ch: 'a', t: 100.123456, g: 1 }, { k: 'c', ch: 't', t: 250.987654, g: 2 }, { k: 'c', ch: ' ', t: 400.0000001, g: 3 }];
  const keys = [{ k: 'd', c: 'KeyA', t: 99.999999 }, { k: 'u', c: 'KeyA', t: 180.555555 }];
  const { raw } = tr.finish({ type: 'relaxed', startedAt: 0, durationMs: 500, words: [{ target: 'at', stream }], keys });
  assert.deepEqual(plain(raw.words[0].stream.map((e) => e.t)), [100.12, 250.99, 400]);
  assert.deepEqual(plain(raw.keys.map((e) => e.t)), [100, 180.56]);
  assert.equal(stream[0].t, 100.123456);
  assert.equal(keys[0].t, 99.999999);
});

// Functionality: a fixed vocabulary is part of what happened, so a rebuild
// from raw exercises reproduces periods when the user fixed it.
test('rebuilding reproduces a period of fixed vocabulary', () => {
  const tr = FT.trainer.create({ seed: 6 });
  const raws = [];
  tr.difficulty.override(2000);
  for (let i = 0; i < 3; i++) raws.push(simulate(tr, 80, Date.UTC(2026, 0, 1 + i)).raw);
  tr.difficulty.override(null);
  raws.push(simulate(tr, 80, Date.UTC(2026, 0, 5)).raw);
  const re = FT.trainer.rebuild(raws);
  assert.deepEqual(plain(re.history().map((h) => h.frontier)), plain(tr.history().map((h) => h.frontier)));
  assert.equal(re.difficulty.state().frontier, tr.difficulty.state().frontier);
  assert.equal(re.difficulty.state().manual, false);
});

// Functionality: every exercise gets fresh text, so repeating an exercise
// (or two exercises in one daily training) never shows the same words or
// the same random sample.
test('consecutive exercises get different words, also within one daily training', () => {
  const tr = FT.trainer.create({ seed: 8 });
  const words = (ex) => ex.words.slice(0, 40).map((w) => w.word).join(' ');
  assert.notEqual(words(tr.newExercise({ type: 'bursts' })), words(tr.newExercise({ type: 'bursts' })));
  const run = 'run-1';
  assert.notEqual(words(tr.newExercise({ type: 'relaxed', run })), words(tr.newExercise({ type: 'relaxed', run })));
  const randoms = (ex) => ex.words.filter((w) => w.source === 'random').slice(0, 10).map((w) => w.word).join(' ');
  assert.notEqual(randoms(tr.newExercise({ type: 'relaxed', run })), randoms(tr.newExercise({ type: 'targeted', run })));
});

test('a benchmark on a one-word corpus does not loop forever', () => {
  const tr = FT.trainer.create({ seed: 1, corpus: FT.corpus.fromList(['only']) });
  assert.ok(tr.newExercise({ type: 'benchmark' }).words.length > 0);
});

// Functionality: fixing or releasing the vocabulary is raw data too, an
// event with its time, so a rebuild applies each in order, also when no
// exercise came between them.
test('rebuilding applies fixing and releasing the vocabulary in order, also with no exercise between them', () => {
  const tr = FT.trainer.create({ seed: 32 });
  const raws = [simulate(tr, 400, Date.UTC(2026, 0, 1)).raw];
  assert.ok(tr.difficulty.state().pool.length);
  const events = [tr.setVocabulary(800, Date.UTC(2026, 0, 1, 12)), tr.setVocabulary(null, Date.UTC(2026, 0, 1, 13))];
  assert.deepEqual(plain(events), [{ at: Date.UTC(2026, 0, 1, 12), frontier: 800 }, { at: Date.UTC(2026, 0, 1, 13), frontier: null }]);
  raws.push(simulate(tr, 400, Date.UTC(2026, 0, 2)).raw);
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 32, vocabularyEvents: JSON.parse(JSON.stringify(events)) });
  assert.deepEqual(plain(rebuilt.profile().difficulty), plain(tr.profile().difficulty));
});

test('setting the vocabulary to what it already is records no event', () => {
  const tr = FT.trainer.create({ seed: 34 });
  assert.equal(tr.setVocabulary(null, Date.UTC(2026, 0, 1)), null);   // already adapting
  assert.ok(tr.setVocabulary(800, Date.UTC(2026, 0, 1, 1)));
  assert.equal(tr.setVocabulary(800, Date.UTC(2026, 0, 1, 2)), null);  // already fixed there
  assert.ok(tr.setVocabulary(null, Date.UTC(2026, 0, 1, 3)));
});

test('a vocabulary fixed after the last exercise is fixed after a rebuild', () => {
  const tr = FT.trainer.create({ seed: 33 });
  const { raw } = simulate(tr, 60, Date.UTC(2026, 0, 1));
  const event = tr.setVocabulary(1500, Date.UTC(2026, 0, 2));
  const rebuilt = FT.trainer.rebuild([raw], { vocabularyEvents: [event] });
  assert.equal(rebuilt.difficulty.state().manual, true);
  assert.equal(rebuilt.difficulty.state().frontier, 1500);
});

test('rebuilding keeps the profile language', () => {
  const tr = FT.trainer.create({ seed: 1, lang: 'en' });
  const { raw } = simulate(tr, 30, Date.UTC(2026, 0, 1));
  assert.equal(FT.trainer.rebuild([raw], { previous: tr.profile() }).profile().lang, 'en');
  assert.equal(FT.trainer.rebuild([Object.assign({}, raw, { lang: 'fr' })], { corpus: FT.corpus.fromList(['le', 'la']) }).profile().lang, 'fr');
});

test('rebuilding restores the stored vocabulary choice, fixed or released', () => {
  const tr = FT.trainer.create({ seed: 9 });
  tr.difficulty.override(1500);
  const { raw } = simulate(tr, 60, Date.UTC(2026, 0, 1));
  tr.difficulty.override(null);
  assert.equal(FT.trainer.rebuild([raw], { previous: tr.profile() }).difficulty.state().manual, false);
});

test('a rebuild takes its language from the earliest exercise', () => {
  const tr = FT.trainer.create({ seed: 1 });
  const a = simulate(tr, 30, Date.UTC(2026, 0, 2)).raw, b = simulate(tr, 30, Date.UTC(2026, 0, 1)).raw;
  const fr = Object.assign({}, b, { lang: 'fr' });
  const re = FT.trainer.rebuild([a, fr], { previous: { lang: 'sv' }, corpus: FT.corpus.fromList(['le', 'la']) });
  assert.equal(re.profile().lang, 'fr');
});

// Functionality: an exercise is recorded (with its identity) when it ends and
// processed when rated, so saving it again cannot make a second copy.
test('recording then processing equals finishing, with the identity fixed at recording', () => {
  const a = FT.trainer.create({ seed: 11 }), b = FT.trainer.create({ seed: 11 });
  const input = { type: 'relaxed', startedAt: Date.UTC(2026, 0, 1), durationMs: 1000, words: [], keys: [] };
  const raw = a.record(Object.assign({ id: 'fixed' }, input));
  assert.equal(raw.id, 'fixed');
  raw.effort = 2;
  const viaRecord = a.process(raw);
  const viaFinish = b.finish(Object.assign({ id: 'fixed', effort: 2 }, input)).summary;
  assert.deepEqual(plain(viaRecord), plain(viaFinish));
});

// Functionality: a past exercise's summary can be shown again, rebuilt from
// its raw record, without changing anything learned.
const shownAgain = (s) => plain({ metrics: s.metrics, timeline: s.timeline, keyStats: s.keyStats, hesitationRate: s.hesitationRate,
  rhythmCv: s.rhythmCv, rollover: s.rollover, difficulty: s.difficulty, frontier: s.frontier, rounds: s.rounds, random: s.random });

test('a past exercise summarised again shows what its summary showed, including that day’s vocabulary decision', () => {
  const tr = FT.trainer.create({ seed: 4 });
  const day = Date.UTC(2026, 0, 1);
  const first = simulate(tr, 160, day);
  for (let i = 1; i < 4; i++) simulate(tr, 160, day + i * 3600e3, { err: true });   // the profile moves on
  const again = tr.summarize(first.raw);
  assert.deepEqual(shownAgain(again), shownAgain(first.summary));
  assert.ok(again.difficulty);
});

test('summarising a past exercise changes nothing learned', () => {
  const tr = FT.trainer.create({ seed: 5 });
  const { raw } = simulate(tr, 120, Date.UTC(2026, 0, 1), { err: true });
  const before = JSON.stringify(tr.profile());
  tr.summarize(JSON.parse(JSON.stringify(raw)));
  assert.equal(JSON.stringify(tr.profile()), before);
});

test('a past speed-bursts summary shows its rounds and targets', () => {
  const tr = FT.trainer.create({ seed: 6 });
  const { words, t } = typeCorrectly(FT, tr.newExercise({ type: 'bursts' }).words.slice(0, 40), { dt: 90 });
  const done = tr.finish({ type: 'bursts', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words,
    rounds: [{ start: 0, end: t / 2 }, { start: t / 2, end: t }] });
  assert.equal(done.summary.rounds.length, 2);
  assert.deepEqual(shownAgain(tr.summarize(done.raw)).rounds, plain(done.summary.rounds));
});

// Functionality: the experimental fluency index (FT.fluency) is computed as
// training goes, from earlier exercises only, so a rebuild reproduces it.
const HOUR = 3600e3, DAY0 = Date.UTC(2026, 0, 1);
const practiseRelaxed = (tr, count, opts = {}, from = 0) => {
  for (let i = 0; i < count; i++) simulate(tr, 60, DAY0 + (from + i) * HOUR, opts);
  return tr.history();
};

test('history entries keep the pace per population, the time corrections took and the errors', () => {
  const tr = FT.trainer.create({ seed: 30 });
  const { raw } = simulate(tr, 60, DAY0, { err: true }), h = tr.history()[0];
  const slips = raw.words.reduce((n, w) => n + (w.target.match(/th/g) || []).length, 0);
  assert.ok(slips > 0);
  near(h.paceMs.within, 120, 1e-6);
  near(h.paceMs.initial, 120, 1e-6);
  near(h.correctionMs, 300 * slips, 1e-6);                      // each: n, 150 ms to erase it, 150 ms to retype h
  assert.equal(h.errors, slips);
});

test('history entries keep the time pauses over 5 s took and the presses', () => {
  const tr = FT.trainer.create({ seed: 30 });
  const { raw } = simulate(tr, 60, DAY0), h = tr.history()[0];
  const presses = raw.words.reduce((n, w) => n + w.target.length + 1, 0);
  assert.equal(h.presses, presses);
  const paused = Object.assign({}, raw, { id: 'paused', durationMs: raw.durationMs + 8000 });
  paused.words = raw.words.map((w, i) => (i < 30 ? w : Object.assign({}, w, { stream: w.stream.map((k) => Object.assign({}, k, { t: k.t + 8000 })) })));
  tr.process(paused);
  near(tr.history()[1].pauseMs - h.pauseMs, 8000, 1e-6);         // 8,120 ms where 120 is the clean pace
});

// Model on the pace before the session: the spread between contexts is in
// the model's ratios, and the pace takes it out (FT.fluency.pace).
test('the pace is measured against the model as it stood before the exercise', () => {
  const tr = FT.trainer.create({ seed: 37 });
  simulate(tr, 60, DAY0);
  const { raw } = simulate(tr, 60, DAY0 + HOUR), h = tr.history()[1];
  const fresh = FT.trainer.create({ seed: 37 });
  simulate(fresh, 60, DAY0);
  const evaluation = fresh.model.evaluate({ day: raw.day });
  const records = FT.timing.extract(raw.words, FT.align.analyzeWords(raw.words, { macros: raw.macros })).records;
  const expected = FT.fluency.pace(records, (r) => FT.model.timeRatio(evaluation, r.ctx + r.ch, fresh.model.config.minN));
  assert.deepEqual(plain(h.paceMs), plain(expected));
});

test('the index takes the declared multi-letter keys of the latest exercise as one press', () => {
  const tr = FT.trainer.create({ seed: 36, settings: { macros: ['th'] } });
  let raw;
  for (let i = 0; i < 3; i++) raw = simulate(tr, 60, DAY0 + i * HOUR).raw;
  const predictOn = (macros) => FT.fluency.index(tr.model.evaluate({ day: raw.day }), tr.history(), FT.fluency.reference(tr.corpus, macros), { minN: tr.model.config.minN }).wpm;
  assert.equal(tr.history()[2].fluencyWpm, predictOn(['th']));
  assert.ok(predictOn(['th']) > predictOn([]));
});

test('exercises get the fluency index once 3 relaxed exercises set its scale', () => {
  const tr = FT.trainer.create({ seed: 31 });
  const h = practiseRelaxed(tr, 3, { effort: 3 });
  assert.equal(h[1].fluencyWpm, undefined);
  assert.ok(h[2].fluencyWpm > 0 && h[2].fluencyCoverage >= 0 && h[2].fluencyCoverage <= 1, JSON.stringify(h[2]));
  simulate(tr, 60, DAY0 + 3 * HOUR, { type: 'warmup' });
  assert.ok(tr.history()[3].fluencyWpm > 0);
});

test('effortless speed is missing until 3 relaxed exercises are rated effort 1 or 2', () => {
  const tr = FT.trainer.create({ seed: 32 });
  practiseRelaxed(tr, 3, { effort: 4 });
  const h = practiseRelaxed(tr, 3, { effort: 2 }, 3);
  assert.ok(h[2].fluencyWpm > 0);
  assert.equal(h[4].effortlessWpm, undefined);
  assert.ok(h[5].effortlessWpm > 0);
});

test('a benchmark trial gets the prediction made before it, whatever its typing', () => {
  const trials = [90, 200].map((dt) => {
    const tr = FT.trainer.create({ seed: 33 });
    practiseRelaxed(tr, 3, { effort: 2 });
    simulate(tr, 60, DAY0 + 3 * HOUR, { type: 'benchmark', dt });
    return tr.history();
  });
  const [fast, slow] = trials.map((h) => h[3]);
  assert.equal(fast.type, 'benchmark');
  assert.ok(fast.fluencyWpm > 0 && fast.effortlessWpm > 0);
  assert.deepEqual([fast.fluencyWpm, fast.effortlessWpm, fast.fluencyCoverage], [slow.fluencyWpm, slow.effortlessWpm, slow.fluencyCoverage]);
  assert.equal(fast.fluencyWpm, trials[0][2].fluencyWpm);
});

test('a benchmark trial’s prediction rests only on the exercises before it', () => {
  const tr = FT.trainer.create({ seed: 33 }), at = DAY0 + 3 * HOUR;
  practiseRelaxed(tr, 3, { effort: 2 });
  const before = FT.fluency.index(tr.model.evaluate({ day: FT.days.number(at) }), tr.history().slice(), FT.fluency.reference(tr.corpus, []), { minN: tr.model.config.minN });
  simulate(tr, 60, at, { type: 'benchmark' });
  const trial = tr.history()[3];
  assert.deepEqual([trial.fluencyWpm, trial.effortlessWpm, trial.fluencyCoverage], [before.wpm, before.effortlessWpm, before.coverage]);
});

test('a benchmark before any relaxed practice gets no fluency index', () => {
  const tr = FT.trainer.create({ seed: 38 });
  simulate(tr, 60, DAY0, { type: 'benchmark' });
  const trial = tr.history()[0];
  assert.deepEqual([trial.fluencyWpm, trial.effortlessWpm, trial.fluencyCoverage], [undefined, undefined, undefined]);
});

test('the index records the multi-letter keys it was typed with', () => {
  const tr = FT.trainer.create({ seed: 36, settings: { macros: ['th'] } });
  practiseRelaxed(tr, 3);
  assert.deepEqual(plain(tr.history()[2].fluencyKeys), ['th']);
  const plainKeys = FT.trainer.create({ seed: 36 });
  assert.equal(practiseRelaxed(plainKeys, 3)[2].fluencyKeys, undefined);
});

test('speed bursts get no fluency index: they never feed the sequence model', () => {
  const tr = FT.trainer.create({ seed: 34 });
  practiseRelaxed(tr, 3);
  simulate(tr, 60, DAY0 + 3 * HOUR, { type: 'bursts' });
  assert.equal(tr.history()[3].fluencyWpm, undefined);
});

test('a rebuild reproduces the fluency index', () => {
  const tr = FT.trainer.create({ seed: 35 });
  const raws = [];
  for (let i = 0; i < 4; i++) raws.push(simulate(tr, 80, DAY0 + i * 864e5, { err: i === 1, effort: 2 }).raw);
  raws.push(simulate(tr, 60, DAY0 + 4 * 864e5, { type: 'benchmark' }).raw);
  const fields = (h) => h.map((e) => [e.paceMs, e.correctionMs, e.errors, e.pauseMs, e.presses, e.fluencyWpm, e.effortlessWpm, e.fluencyCoverage]);
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 35 });
  assert.ok(tr.history()[4].fluencyWpm > 0);
  assert.deepEqual(plain(fields(rebuilt.history())), plain(fields(tr.history())));
});

// Functionality: words you stumble on (FT.words), end to end: the trainer
// judges each word against what the sequence model predicted before the
// exercise, trains the flagged ones in targeted practice, keeps their
// evidence in the profile, and a rebuild gives it again. Speed bursts never
// feed it (product decision), as they never feed the sequences.
const EVERYDAY = ['water', 'house', 'people', 'little', 'should', 'think', 'great', 'where', 'there', 'about', 'other', 'which', 'their', 'would', 'these', 'thing'];
// An exercise of `type` over these words, each 3 times, with "beautiful"
// among them `hard` times, typed at 120 ms a key; every "beautiful" slips
// on one of its letters, in turn, then is corrected.
function typeWithBeautiful(tr, type, startedAt, { hard = 6, seed = 1 } = {}) {
  const rng = FT.rng(seed), targets = [];
  for (let i = 0; i < 3; i++) EVERYDAY.forEach((w) => targets.push(w));
  for (let i = 0; i < hard; i++) targets.splice(Math.floor(rng() * targets.length), 0, 'beautiful');
  const s = FT.session.create(targets);
  let t = 0, slips = 0;
  for (const w of s.state().words.slice()) {
    Array.from(w.target + ' ').forEach((ch, pos) => {
      if (w.target === 'beautiful' && pos === slips % 9) { s.input({ kind: 'text', data: 'z', t: (t += 120) }); s.input({ kind: 'back', t: (t += 150) }); }
      s.input({ kind: 'text', data: ch, t: (t += 120) });
    });
    if (w.target === 'beautiful') slips++;
  }
  const input = { type, startedAt, durationMs: t, words: s.state().words.filter((x) => x.committed) };
  if (type === 'bursts') input.rounds = [{ start: 0, end: t }];
  return tr.finish(input);
}
// Two exercises a day over `days` days, from 1 Jan 2026 (or `exercises` of them).
const exerciseTime = (i) => Date.UTC(2026, 0, 1 + Math.floor(i / 2), 9 + i % 2);
function daysWithBeautiful(tr, days, type = 'relaxed', exercises = 2 * days) {
  const raws = [];
  for (let i = 0; i < exercises; i++) raws.push(typeWithBeautiful(tr, type, exerciseTime(i), { seed: i + 1 }).raw);
  return raws;
}

// Its slips also flag sequences inside it, some drawn to wait their turn
// (FT.effect), so it is asked about once their wait is over.
test('a word with more errors than its letters predict, on several days, is trained as a word in targeted practice', () => {
  const tr = FT.trainer.create({ seed: 21, now: () => Date.UTC(2026, 0, 4 + FT.effect.WAITING_DAYS, 12) });
  daysWithBeautiful(tr, 3);
  const [word] = tr.wordTargets();
  assert.equal(word.key, 'beautiful');
  assert.equal(word.kind, 'word');
  assert.equal(tr.explainWord('beautiful').state, 'weak');
  const ex = tr.newExercise({ type: 'targeted' });
  assert.equal(ex.words.filter((w) => w.word === 'beautiful' && w.target === 'beautiful').length, 3);
});

test('a word is judged against what the model predicted before its exercise, so the first exercise’s words wait', () => {
  const tr = FT.trainer.create({ seed: 24, now: () => Date.UTC(2026, 0, 1, 12) });
  typeWithBeautiful(tr, 'relaxed', Date.UTC(2026, 0, 1, 9));
  assert.deepEqual(plain(tr.profile().words.words), {});
  typeWithBeautiful(tr, 'relaxed', Date.UTC(2026, 0, 1, 10), { seed: 2 });
  assert.ok('water' in tr.profile().words.words);
});

test('the words’ judgement, asked on the day of an exercise, carries the stages that exercise left', () => {
  const tr = FT.trainer.create({ seed: 21, now: () => exerciseTime(4) });
  daysWithBeautiful(tr, 3, 'relaxed', 5);
  assert.deepEqual(plain(tr.profile().words.words.beautiful.g), { name: 'weak' });
  assert.equal(tr.evaluateWords().get('beautiful').stage.name, 'weak');
});

// User decision: a word in training waits while a sequence inside it waits
// its turn on the effect measure's waiting list, and trains once it is over.
test('a word in training is held back while a sequence inside it waits its turn, and trains after', () => {
  const tr = FT.trainer.create({ seed: 21, now: () => Date.UTC(2026, 0, 4, 12) });
  daysWithBeautiful(tr, 3);
  const profile = JSON.parse(JSON.stringify(tr.profile()));
  const today = FT.days.number(Date.UTC(2026, 0, 4, 12)), unseen = { measuredWithin: () => [0, 0, 0, 0] };
  const effect = FT.effect.create(profile.effect, unseen);
  // a sequence inside it not yet decided, confirmed today and drawn to wait
  const inside = ['bea', 'eau', 'aut', 'uti', 'tif', 'ifu', 'ful'].find((key) => !effect.has({ kind: 'sequence', key }));
  effect.enrol({ kind: 'sequence', key: inside, reasons: ['errors'] }, today, true);
  profile.effect = JSON.parse(JSON.stringify(effect.toJSON()));
  const on = (t) => FT.trainer.create({ seed: 21, profile, now: () => t });
  const waiting = on(Date.UTC(2026, 0, 4, 12));
  assert.deepEqual(plain(waiting.wordTargets()), []);
  const [held] = waiting.heldWords();
  assert.equal(held.key, 'beautiful');
  assert.ok(held.waitsFor.some((s) => s.key === inside && s.until === today + FT.effect.WAITING_DAYS), JSON.stringify(held.waitsFor));
  assert.deepEqual(plain(waiting.explainWord('beautiful').waitsFor), plain(held.waitsFor));
  assert.equal(waiting.newExercise({ type: 'targeted' }).words.filter((w) => w.target === 'beautiful').length, 0);
  assert.deepEqual(plain(waiting.focusWords().map((w) => w.key)), ['beautiful'], 'still on the Focus list');
  const after = on(Date.UTC(2026, 0, 4 + FT.effect.WAITING_DAYS, 12));
  assert.deepEqual(plain(after.wordTargets().map((t) => t.key)), ['beautiful']);
});

test('speed bursts never feed the words', () => {
  const tr = FT.trainer.create({ seed: 22, now: () => Date.UTC(2026, 0, 4, 12) });
  daysWithBeautiful(tr, 3, 'bursts');
  assert.deepEqual(plain(tr.profile().words.words), {});
});

test('a rebuild from the raw exercises gives the same words and their stages', () => {
  const tr = FT.trainer.create({ seed: 23, now: () => Date.UTC(2026, 0, 4, 12) });
  const raws = daysWithBeautiful(tr, 3);
  const rebuilt = FT.trainer.rebuild(JSON.parse(JSON.stringify(raws)), { seed: 23 });
  assert.ok(tr.profile().words.words.beautiful.g, 'beautiful has a stage');
  assert.deepEqual(plain(rebuilt.profile().words), plain(tr.profile().words));
});
