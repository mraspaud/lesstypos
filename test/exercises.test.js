'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { typist, typeCorrectly, correctly, slipOnTh } = require('./helpers/typing');

// Functionality: each exercise type draws its words from the right source.
const FT = load();

const typeAll = (items, t0 = 0) => typeCorrectly(FT, items, { dt: 110, at: t0 + 110 });

test('warm-up uses familiar words below the current vocabulary frontier', () => {
  const tr = FT.trainer.create({ seed: 1 });
  tr.difficulty.override(1000); tr.difficulty.override(null);
  const ex = tr.newExercise({ type: 'warmup' });
  const ranks = ex.words.map((w) => tr.corpus.rankOf(w.word));
  assert.ok(Math.max(...ranks) < 1000, String(Math.max(...ranks)));
  assert.ok(ex.words.every((w) => !w.target));
});

test('speed bursts use familiar words', () => {
  const tr = FT.trainer.create({ seed: 2 });
  tr.difficulty.override(1000); tr.difficulty.override(null);
  const ranks = tr.newExercise({ type: 'bursts' }).words.map((w) => tr.corpus.rankOf(w.word));
  assert.ok(Math.max(...ranks) < 1000);
});

test('targeted practice is denser in training sequences than relaxed practice', () => {
  const tr = FT.trainer.create({ seed: 3 });
  // two sessions with errors on "h" after "t" so "th" becomes a training target
  for (let i = 0; i < 2; i++) {
    const ex = tr.newExercise({ type: 'relaxed' });
    const s = FT.session.create(ex.words.slice(0, 200));
    typist(s, { at: i * 1e7 + 120, dt: 120 }).type(slipOnTh(correctly(s.state().words)));
    tr.finish({ type: 'relaxed', startedAt: Date.UTC(2026, 0, 1) + i * 864e5, durationMs: 1, words: s.state().words.filter((w) => w.committed) });
  }
  const share = (type) => { const w = tr.newExercise({ type }).words; return w.filter((x) => x.source === 'target').length / w.length; };
  assert.ok(share('targeted') > share('relaxed') + 0.1);
});

test('targeted practice without any training target says so', () => {
  const tr = FT.trainer.create({ seed: 4 });
  assert.equal(tr.newExercise({ type: 'targeted' }).noTargets, true);
});

test('prose continues from the saved position and more() follows on', () => {
  const tr = FT.trainer.create({ seed: 5 });
  const text = { id: 't1', words: ['It', 'was', 'the', 'best', 'of', 'times,', 'it', 'was', 'the', 'worst'], pos: 3 };
  const ex = tr.newExercise({ type: 'prose', text, batch: 4 });
  assert.deepEqual(plain(ex.words.map((w) => w.word)), ['best', 'of', 'times,', 'it']);
  assert.ok(ex.words.every((w) => w.source === 'prose'));
  assert.deepEqual(plain(ex.more(10).map((w) => w.word)), ['was', 'the', 'worst']);
});

test('a finished prose exercise records how far the text advanced', () => {
  const tr = FT.trainer.create({ seed: 6 });
  const text = { id: 't1', words: 'one two three four five six seven eight nine ten eleven twelve'.split(' '), pos: 2 };
  const ex = tr.newExercise({ type: 'prose', text });
  const { words, t } = typeAll(ex.words.slice(0, 5));
  const { raw } = tr.finish({ type: 'prose', startedAt: Date.UTC(2026, 0, 1), durationMs: t, words, text: { id: 't1', from: 2 } });
  assert.deepEqual(plain(raw.text), { id: 't1', from: 2, to: 7 });
});

test('only relaxed practice changes vocabulary difficulty', () => {
  for (const type of ['warmup', 'targeted', 'bursts', 'prose']) {
    const tr = FT.trainer.create({ seed: 7 });
    const text = { id: 'x', words: Array(300).fill('word'), pos: 0 };
    const ex = tr.newExercise({ type, text });
    const { words, t } = typeAll(ex.words.slice(0, 160));
    const { summary } = tr.finish({ type, startedAt: Date.UTC(2026, 0, 1), durationMs: t, words });
    assert.equal(summary.difficulty, null, type);
    assert.equal(tr.difficulty.state().frontier, 200, type);
  }
});

// Functionality: the benchmark is a pure yardstick (user decision): common
// words, unbiased, never changing statistics, difficulty or targets.
function finishTyped(tr, type, extra = {}) {
  const ex = tr.newExercise({ type });
  const s = FT.session.create(ex.words.slice(0, 120));
  let t = 0;
  for (const w of s.state().words.slice(0, 120)) {
    let prev = '';
    for (const ch of w.target + ' ') {
      if (ch === 'h' && prev === 't') { s.input({ kind: 'text', data: 'x', t: (t += 100) }); s.input({ kind: 'back', t: (t += 100) }); }
      s.input({ kind: 'text', data: ch, t: (t += 100) }); prev = ch;
    }
  }
  return tr.finish(Object.assign({ type, startedAt: Date.UTC(2026, 0, 1), durationMs: t, words: s.state().words.filter((w) => w.committed) }, extra));
}

test('benchmark words are unbiased common words', () => {
  const tr = FT.trainer.create({ seed: 20 });
  const ex = tr.newExercise({ type: 'benchmark' });
  assert.ok(ex.words.every((w) => tr.corpus.rankOf(w.word) < 5000 && w.source === 'benchmark' && !w.target));
  assert.ok(Math.max(...ex.words.map((w) => tr.corpus.rankOf(w.word))) > 1000); // not limited to the frontier
});

test('a benchmark changes no statistics, difficulty or targets', () => {
  const tr = FT.trainer.create({ seed: 21 });
  const before = JSON.stringify({ m: tr.profile().model, s: tr.profile().subs, d: tr.profile().difficulty });
  const { summary, raw } = finishTyped(tr, 'benchmark', { set: 'b1' });
  assert.equal(raw.set, 'b1');
  assert.equal(summary.difficulty, null);
  assert.equal(JSON.stringify({ m: tr.profile().model, s: tr.profile().subs, d: tr.profile().difficulty }), before);
  assert.equal(tr.history()[0].type, 'benchmark');
  assert.equal(tr.history()[0].benchmarkSet, 'b1');
});

test('a benchmark set is scored by the median of its trials', () => {
  const h = [
    { type: 'benchmark', benchmarkSet: 'b1', wpm: 60, firstAttemptAccuracy: 0.97, startedAt: 1 },
    { type: 'benchmark', benchmarkSet: 'b1', wpm: 70, firstAttemptAccuracy: 0.99, startedAt: 2 },
    { type: 'benchmark', benchmarkSet: 'b1', wpm: 64, firstAttemptAccuracy: 0.98, startedAt: 3 },
    { type: 'relaxed', wpm: 99, firstAttemptAccuracy: 1, startedAt: 4 },
  ];
  assert.deepEqual(plain(FT.progress.benchmarkResult(h, 'b1')), { set: 'b1', trials: 3, wpm: 64, firstAttemptAccuracy: 0.98, min: 60, max: 70, startedAt: 1 });
});

test('restarting a benchmark gives a fresh sample', () => {
  const tr = FT.trainer.create({ seed: 22 });
  const a = tr.newExercise({ type: 'benchmark' }).words.slice(0, 20).map((w) => w.word).join(' ');
  const b = tr.newExercise({ type: 'benchmark' }).words.slice(0, 20).map((w) => w.word).join(' ');
  assert.notEqual(a, b);
});

// Functionality: the targets of an exercise. Errors come first (user
// decision), but many sequences with more errors must not crowd out the due
// reviews or every slower sequence: due reviews and the others are chosen
// apart, and the others keep a few places beside the ones with more errors.
const targetOf = (key, stage, { errors = false, due = false, priority = 1 } = {}) => ({ key, stage, errors, due, priority, excess: 0.5 });
// What the trainer gives an exercise to build from (FT.exercises.build's ctx): nothing in training, unless o says.
const exerciseCtx = (o = {}) => ({ corpus: FT.corpus.get('en'), frontier: 266, nextSeed: () => 9, trainingTargets: () => [], contrastPairs: () => [],
  wordTargets: () => [], ...o });
const exerciseTargets = (targets) => FT.exercises.build(exerciseCtx({ frontier: 2000, nextSeed: () => 1, trainingTargets: () => targets }), { type: 'targeted' });
const MANY_ERRORS = ['th', 'he', 'in', 'er', 'an', 're', 'on', 'at', 'en', 'nd', 'ti', 'es'].map((k) => targetOf(k, 'weak', { errors: true }));
const DUE_REVIEW = targetOf('or', 'consolidating', { due: true, priority: 0.3 });
const SLOWER = targetOf('ing', 'weak'), IMPROVING = targetOf('te', 'improving', { priority: 0.6 });

test('many sequences with more errors leave the due review and the slower sequences in the exercise', () => {
  const ex = exerciseTargets([...MANY_ERRORS, SLOWER, IMPROVING, DUE_REVIEW]);
  const keys = ex.targets.map((t) => t.key);
  for (const k of ['or', 'ing', 'te']) assert.ok(keys.includes(k), k);
  assert.ok(ex.words.some((w) => w.source === 'maintenance' && w.target === 'or'));
  assert.ok(ex.words.some((w) => w.source === 'target' && w.target === 'ing'));
});

test('the places one kind of sequence cannot fill go to the other kind', () => {
  const manySlower = MANY_ERRORS.map((t) => ({ ...t, key: t.key + ' ', errors: false }));
  const keysOf = (targets) => exerciseTargets(targets).targets.map((t) => t.key);
  const fewOthers = keysOf([...MANY_ERRORS, SLOWER]);
  assert.equal(fewOthers.length, 10);
  assert.ok(fewOthers.includes('ing'));
  const fewErrors = keysOf([...MANY_ERRORS.slice(0, 2), ...manySlower]);
  assert.equal(fewErrors.length, 10);
  assert.ok(fewErrors.includes('th') && fewErrors.includes('he'));
});

// Functionality: words you stumble on (FT.words) are trained in targeted
// practice, after the sequences, and a word can be practised on its own
// (pinned), as a sequence can.
const word = (key) => ({ key, kind: 'word', priority: 1, stage: 'weak', errors: true });
const timesOf = (ex, key) => ex.words.filter((w) => w.word === key && w.target === key).length;

test('targeted practice trains the words in training, at most 3 of them; relaxed practice does not', () => {
  const ctx = exerciseCtx({ wordTargets: () => ['beautiful', 'because', 'through', 'people'].map(word) });
  const targeted = FT.exercises.build(ctx, { type: 'targeted' });
  assert.deepEqual(plain(targeted.wordTargets.map((t) => t.key)), ['beautiful', 'because', 'through']);
  assert.deepEqual(['beautiful', 'because', 'through', 'people'].map((k) => timesOf(targeted, k)), [3, 3, 3, 0]);
  assert.equal(targeted.noTargets, false);
  assert.equal(FT.exercises.build(ctx, { type: 'relaxed' }).words.filter((w) => w.target).length, 0);
});

test('a pinned word gives an exercise built around it, without the targets in training', () => {
  const ctx = exerciseCtx({ trainingTargets: () => [{ key: 'str', priority: 1, stage: 'weak', errors: true }], wordTargets: () => [word('because')] });
  const ex = FT.exercises.build(ctx, { type: 'targeted', pinnedWord: 'beautiful' });
  assert.ok(timesOf(ex, 'beautiful') > 50, String(timesOf(ex, 'beautiful')));
  assert.deepEqual(plain([...new Set(ex.words.filter((w) => w.target).map((w) => w.target))]), ['beautiful']);
  assert.equal(ex.noTargets, false);
});

test('the targeted card says it mixes in the words you stumble on', () => {
  const ex = FT.exercises.build(exerciseCtx({ wordTargets: () => [word('beautiful')] }), { type: 'targeted' });
  assert.match(FT.exercises.instructions('targeted', {}, ex).counts, /words you stumble on/);
});
