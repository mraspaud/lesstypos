'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: today's focus is one line on what the training works on
// first: slip pairs told apart, then sequences with more errors, then due
// checks, then slower sequences, then the words you stumble on; nothing
// when there is none of them.
const FT = load();

const target = (key, o = {}) => Object.assign({ key, stage: 'weak', due: false, state: 'weak', errors: true }, o);
const weak = (key) => target(key);
const due = (key) => target(key, { stage: 'consolidating', due: true, state: 'ok', errors: false });
const slower = (key) => target(key, { state: 'hesitant', errors: false });
const pair = (expected, actual) => ({ expected, actual, examples: [] });
const EVERY_STEP = ['warmup', 'relaxed', 'bursts', 'prose', 'targeted'];
const word = (key) => ({ key, kind: 'word', stage: 'weak', due: false, errors: true });
const trainerState = (o) => Object.assign({ targets: [], contrastPairs: [], wordTargets: [], steps: EVERY_STEP }, o);
const focus = (o) => plain(FT.focus.today(trainerState(o)));
const shown = (o) => FT.fmt.focusPhrase(FT.focus.today(trainerState(o)));

test('slip pairs in contrast training come first: telling the intended letter from the one typed', () => {
  const f = focus({ contrastPairs: [pair('t', 'd'), pair('l', 'n')], targets: [weak('nt')] });
  assert.deepEqual(f, { kind: 'contrast', items: [{ intended: 't', typed: 'd' }, { intended: 'l', typed: 'n' }] });
  assert.equal(shown({ contrastPairs: [pair('t', 'd'), pair('l', 'n')] }), 'telling <span class="seq">t</span> from <span class="seq">d</span> and <span class="seq">l</span> from <span class="seq">n</span>');
});

test('without slip pairs, the sequences with more errors come next', () => {
  assert.deepEqual(focus({ targets: [weak('nt'), weak('oun'), due('ea'), slower('ts ')] }), { kind: 'errors', items: [{ key: 'nt' }, { key: 'oun' }] });
  assert.equal(shown({ targets: [weak('nt'), weak('oun')] }), 'fewer errors in <span class="seq">nt</span> and <span class="seq">oun</span>');
});

test('then the checks that are due, then the slower sequences', () => {
  assert.deepEqual(focus({ targets: [slower('eal'), due('nt'), due('oun')] }), { kind: 'checks', items: [{ key: 'nt' }, { key: 'oun' }] });
  assert.equal(shown({ targets: [due('nt'), due('oun')] }), 'checking <span class="seq">nt</span> and <span class="seq">oun</span> again');
  assert.deepEqual(focus({ targets: [slower('eal'), slower('ts ')] }), { kind: 'smoother', items: [{ key: 'eal' }, { key: 'ts ' }] });
  assert.equal(shown({ targets: [slower('eal'), slower('ts ')] }), 'smoother <span class="seq">eal</span> and <span class="seq">ts␣</span>');
});

test('a due check of a sequence with more errors is a check, not training', () => {
  assert.equal(focus({ targets: [target('nt', { due: true, stage: 'consolidating' })] }).kind, 'checks');
});

test('the line names the first two, in the order training takes them', () => {
  assert.deepEqual(focus({ targets: [weak('a'), weak('b'), weak('c')] }).items.map((x) => x.key), ['a', 'b']);
  assert.equal(shown({ targets: [weak('nt')] }), 'fewer errors in <span class="seq">nt</span>');
});

test('nothing in training: no focus', () => {
  assert.equal(focus({}), null);
  assert.equal(focus({ targets: [target('ab', { stage: 'improving', state: 'ok', errors: false })] }), null);
  assert.equal(FT.fmt.focusPhrase(null), '');
});

test('the focus names only what today’s run trains: slip pairs in targeted practice, sequences in relaxed or targeted practice', () => {
  const both = { contrastPairs: [pair('t', 'd')], targets: [weak('nt')] };
  assert.equal(focus(Object.assign({ steps: ['warmup', 'relaxed', 'prose'] }, both)).kind, 'errors', 'no targeted practice today');
  assert.equal(focus(Object.assign({ steps: ['targeted'] }, both)).kind, 'contrast');
  assert.equal(focus(Object.assign({ steps: ['warmup', 'bursts', 'prose'] }, both)), null, 'neither runs today');
  assert.equal(focus({ steps: ['relaxed'], targets: [slower('eal')] }).kind, 'smoother');
});

test('the words you stumble on come last, when targeted practice runs today', () => {
  const words = { wordTargets: [word('young'), word('dwarfs'), word('down')] };
  assert.deepEqual(focus(words), { kind: 'words', items: [{ key: 'young' }, { key: 'dwarfs' }] });
  assert.equal(shown(words), 'the words <span class="seq">young</span> and <span class="seq">dwarfs</span>');
  assert.equal(shown({ wordTargets: [word('young')] }), 'the word <span class="seq">young</span>');
  assert.equal(focus({ targets: [slower('eal')], ...words }).kind, 'smoother');
  assert.equal(focus({ steps: ['relaxed'], ...words }), null);
});

test('the words named are those an exercise would train first (FT.words.forExercise), not the first in training', () => {
  const slowerWord = (key) => ({ ...word(key), errors: false });
  const wordTargets = [word('young'), word('dwarfs'), word('down'), slowerWord('great'), { ...slowerWord('than'), due: true }];
  assert.deepEqual(focus({ wordTargets }), { kind: 'words', items: [{ key: 'young' }, { key: 'great' }] });
});

test('a daily training keeps the focus it started with, so its summary can say what it was', () => {
  const started = focus({ targets: [weak('nt')] });
  const run = FT.programme.runner(FT.programme.DEFAULT, { day: 3, focus: started });
  run.complete({});
  const saved = plain(FT.settings.clean({ programmeRun: plain(run.toJSON()) }).programmeRun);
  assert.deepEqual(saved.focus, started);
  assert.deepEqual(plain(FT.programme.resume(saved, 3).focus()), started);
  assert.equal(FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).focus(), null);
});

test('a stored focus is kept only when it is one the training could have had', () => {
  const runWith = (f) => FT.settings.clean({ programmeRun: Object.assign(plain(FT.programme.runner(FT.programme.DEFAULT, { day: 3 }).toJSON()), { focus: f }) }).programmeRun;
  for (const bad of [{ kind: 'evil', items: [{ key: 'a' }] }, { kind: 'errors', items: [{ key: 7 }] }, { kind: 'contrast', items: [{ intended: 't' }] }, { kind: 'errors', items: [] }, 'x']) {
    assert.equal(runWith(bad).focus, null, JSON.stringify(bad));
  }
  assert.deepEqual(plain(runWith({ kind: 'contrast', items: [{ intended: 't', typed: 'd', extra: '<b>' }] }).focus), { kind: 'contrast', items: [{ intended: 't', typed: 'd' }] });
  assert.deepEqual(plain(runWith({ kind: 'words', items: [{ key: 'young' }] }).focus), { kind: 'words', items: [{ key: 'young' }] });
});
