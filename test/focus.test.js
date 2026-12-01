'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: today's focus is one line on what the training works on
// first: slip pairs told apart, then sequences with more errors, then due
// checks, then slower sequences; nothing when there is none of them.
const FT = load();

const target = (key, o = {}) => Object.assign({ key, stage: 'weak', due: false, state: 'weak', errors: true }, o);
const weak = (key) => target(key);
const due = (key) => target(key, { stage: 'consolidating', due: true, state: 'ok', errors: false });
const slower = (key) => target(key, { state: 'hesitant', errors: false });
const pair = (expected, actual) => ({ expected, actual, examples: [] });
const focus = (o) => plain(FT.focus.today(Object.assign({ targets: [], contrastPairs: [] }, o)));
const shown = (o) => FT.fmt.focusPhrase(FT.focus.today(Object.assign({ targets: [], contrastPairs: [] }, o)));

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
  assert.equal(FT.focus.today({ targets: [], contrastPairs: [] }), null);
  assert.equal(FT.focus.today({ targets: [target('ab', { stage: 'improving', state: 'ok', errors: false })], contrastPairs: [] }), null);
  assert.equal(FT.fmt.focusPhrase(null), '');
});
