'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: measuring whether training helps (FT.effect). A random half
// of the newly confirmed items waits before it is trained (a waiting-list
// control), and the change of trained items is compared with the change of
// waiting ones over the same days, in words the trainer did not choose.
const FT = load();

const letters = Array.from('abcdefghijklmnopqrstuvwxyz ');
const twoLetters = letters.flatMap((a) => letters.map((b) => a + b));
const sequenceKeys = () => twoLetters.map(FT.effect.itemKey.sequence);
// Sequences of two letters that the waiting list draws to wait (or not).
const drawn = (waits) => twoLetters.filter((k) => FT.effect.waits(FT.effect.itemKey.sequence(k)) === waits);

test('the waiting list takes about half of the items, drawn at random', () => {
  const keys = sequenceKeys(), waiting = keys.filter(FT.effect.waits).length;
  assert.ok(Math.abs(waiting / keys.length - 0.5) < 0.05, waiting + ' of ' + keys.length);
});

test('whether an item waits depends on its key only, so a rebuild draws the same', () => {
  const keys = sequenceKeys(), again = load();
  assert.deepEqual(keys.map((k) => again.effect.waits(k)), keys.map((k) => FT.effect.waits(k)));
});

test('the waiting list enrols sequences and, now that contrast words train them, slip pairs', () => {
  assert.deepEqual(['sequence', 'pair'].map((kind) => FT.effect.drawsFor(kind, FT.effect.WAITING_LIST)), [true, true]);
  assert.deepEqual(['sequence', 'pair'].map((kind) => FT.effect.drawsFor(kind, 1)), [true, false]);
  assert.deepEqual(['sequence', 'pair'].map((kind) => FT.effect.drawsFor(kind, undefined)), [false, false]);
  assert.deepEqual([...FT.effect.create().report(0).measures.map((m) => m.kind)], ['sequence', 'sequence', 'pair']);
});

test('a sequence and a slip pair have keys of their own', () => {
  assert.notEqual(FT.effect.itemKey.sequence('tn'), FT.effect.itemKey.pair('t', 'n'));
  assert.notEqual(FT.effect.itemKey.pair('t', 'n'), FT.effect.itemKey.pair('n', 't'));
});

// ---------- what an exercise shows of each item ----------
// Words as an exercise typed them: [target, source] each, typed by script.
// A sequence's keystrokes are measured with the model's evidence
// (FT.evidence's measured split); the tally holds the rest.
const { typedWords } = require('./helpers/typing');
// A contrast word's pair (FT.generator) is { intended, typed }.
function exercise(words, script) {
  const typed = typedWords(FT, words.map(([word, source, target, contrast]) => ({ word, source, target, contrast })), script);
  return FT.effect.tally({ words: typed, analyses: FT.align.analyzeWords(typed, {}), options: {} });
}

test('an exercise’s slips are measured on the words the trainer did not choose: prose, the random sample and frontier words', () => {
  const seen = exercise([['cat', 'random'], ['cat', 'target'], ['cat', 'prose'], ['cat', 'maintenance'], ['cat', 'frontier']],
    'cs<at ' + 'cs<at ' + 'cs<at ' + 'cs<at ' + 'cat ');
  assert.equal(seen.presses.a, 3);
  assert.equal(seen.slips[FT.effect.itemKey.pair('a', 's')], 2);
});

test('a keystroke is measured when it was typed in a measured word', () => {
  assert.deepEqual(['random', 'frontier', 'prose', 'target', 'maintenance', null].map((source) => FT.effect.measuredRecord({ source })),
    [true, true, true, false, false, false]);
});

test('an exercise counts the presses of a slip pair’s intended key in its own contrast words only, not in the other chosen words', () => {
  const sc = { intended: 's', typed: 'c' }, ln = { intended: 'l', typed: 'n' };
  const seen = exercise([['sets', 'target', null, sc], ['cell', 'target', null, sc], ['line', 'target', null, ln], ['so', 'target', 'so'], ['sun', 'maintenance', 'su'], ['sit', 'random']],
    'sets cell line so sun sit ');
  assert.deepEqual({ ...seen.contrastPresses }, { [FT.effect.itemKey.pair('s', 'c')]: 2, [FT.effect.itemKey.pair('l', 'n')]: 1 });
});

test('an exercise counts the words chosen for each sequence', () => {
  const seen = exercise([['tin', 'target', 'in'], ['pin', 'target', 'in'], ['tin', 'maintenance', 'ti'], ['at', 'random']], 'tin pin tin at ');
  assert.deepEqual({ ...seen.targeted }, { in: 2, ti: 1 });
});

// A word you stumble on (FT.words) is trained as itself: a word of 4
// letters is no carrier chosen for the sequence of the same letters; the
// exercise counts it among the words trained instead.
test('a word trained as a word you stumble on is no word chosen for a sequence, and is counted as a word trained', () => {
  const typed = typedWords(FT, [{ word: 'down', source: 'target', target: 'down', wordTarget: true }, { word: 'town', source: 'target', target: 'own' }], 'down town ');
  const seen = FT.effect.tally({ words: typed, analyses: FT.align.analyzeWords(typed, {}), options: {} });
  assert.deepEqual({ ...seen.targeted }, { own: 1 });
  assert.deepEqual({ ...seen.trainedWords }, { down: 1 });
});

// ---------- trained against waiting ----------
const DAYS = FT.effect.WAITING_DAYS;
const sequenceSeen = (key, [n, errors, timed = 0, logSum = 0]) => ({ sequences: { [key]: [n, errors, timed, logSum] }, presses: {}, slips: {} });
const pairSeen = (expected, actual, presses, slips) => ({ sequences: {}, presses: { [expected]: presses }, slips: { [FT.effect.itemKey.pair(expected, actual)]: slips } });
// An effect measure over a stand-in for the evidence: what was measured of
// each sequence in the window before it is confirmed is set with before(key,
// seen); windows lists the windows asked for.
function effectMeasure() {
  const befores = {}, windows = [];
  const effect = FT.effect.create(null, { measuredWithin: (key, from, to) => { windows.push([key, from, to]); return (befores[key] || [0, 0, 0, 0]).slice(); } });
  return Object.assign(effect, { before: (key, seen) => { befores[key] = seen; }, windows });
}
// One sequence confirmed on `day`, waiting or trained: what was seen of it
// up to then, and in the days after.
function sequencePeriod(effect, key, day, before, after, waits = false, reasons = ['errors', 'time']) {
  effect.before(key, before);
  effect.enrol({ kind: 'sequence', key, reasons }, day, waits);
  effect.observe(sequenceSeen(key, after), day + 1);
}
const measureNamed = (report, name) => report.measures.find((m) => m.measure === name);

test('an item changes from the days up to its confirmation to the days after it, in each measure', () => {
  const effect = effectMeasure();
  sequencePeriod(effect, 'rn', 3, [100, 20, 50, 1], [100, 10, 50, 0]);
  effect.observe(pairSeen('t', 'd', 40, 4), 3);
  effect.enrol({ kind: 'pair', expected: 't', actual: 'd' }, 3);
  effect.observe(pairSeen('t', 'd', 40, 1), 9);
  const report = effect.report(3 + DAYS);
  const change = (name) => { const m = measureNamed(report, name); return (m.trained.n ? m.trained : m.waiting).changes[0]; };
  assert.ok(Math.abs(change('errors') - (0.1 - 0.2)) < 1e-9);
  assert.ok(Math.abs(change('time') - (0 - 0.02)) < 1e-9);
  assert.ok(Math.abs(change('slips') - (1 / 40 - 4 / 40)) < 1e-9);
});

test('the days before a sequence are the evidence’s two weeks up to and with its confirmation', () => {
  const effect = effectMeasure();
  effect.before('rn', [50, 10, 0, 0]);
  effect.enrol({ kind: 'sequence', key: 'rn' }, DAYS);
  assert.deepEqual(effect.windows, [['rn', 0, DAYS]]);
  assert.deepEqual([...effect.items()[FT.effect.itemKey.sequence('rn')].before], [50, 10, 0, 0]);
});

test('the days before a slip pair reach back two weeks; the days after end when a waiting item would join training', () => {
  const effect = FT.effect.create(), key = FT.effect.itemKey.pair('t', 'd');
  effect.observe(pairSeen('t', 'd', 50, 5), 0);                // too long before
  effect.observe(pairSeen('t', 'd', 50, 1), 1);
  effect.enrol({ kind: 'pair', expected: 't', actual: 'd' }, DAYS);
  effect.observe(pairSeen('t', 'd', 40, 2), DAYS + 1);
  effect.observe(pairSeen('t', 'd', 50, 50), 2 * DAYS);         // the waiting item joins training that day
  assert.deepEqual([...effect.items()[key].before], [50, 1]);
  assert.deepEqual([...effect.items()[key].after], [40, 2]);
});

test('only the last two weeks of presses and slips are kept, and no sequence', () => {
  const effect = FT.effect.create();
  for (let day = 0; day < 3 * DAYS; day++) effect.observe({ ...pairSeen('t', 'd', 10, 1), sequences: { rn: [10, 1, 0, 0] } }, day);
  const recent = effect.toJSON().recent;
  assert.equal(Object.keys(recent).length, DAYS);
  Object.values(recent).forEach((day) => assert.deepEqual(Object.keys(day).sort(), ['presses', 'slips']));
});

test('an item waits as it was decided when it was enrolled, with no draw of its own', () => {
  const effect = effectMeasure();
  effect.enrol({ kind: 'sequence', key: drawn(false)[0] }, 2, true);
  effect.enrol({ kind: 'sequence', key: drawn(true)[0] }, 2, false);
  assert.equal(effect.items()[FT.effect.itemKey.sequence(drawn(false)[0])].waits, true);
  assert.equal(effect.items()[FT.effect.itemKey.sequence(drawn(true)[0])].waits, false);
});

test('an item is enrolled once, on the day it was first confirmed', () => {
  const effect = effectMeasure();
  effect.enrol({ kind: 'sequence', key: 'rn' }, 2);
  effect.enrol({ kind: 'sequence', key: 'rn' }, 9);
  assert.equal(effect.items()[FT.effect.itemKey.sequence('rn')].day, 2);
});

test('an item confirmed before the waiting list took its kind in is exempt: never enrolled after, nor counted', () => {
  const effect = effectMeasure(), td = { kind: 'pair', expected: 't', actual: 'd' };
  effect.exempt(td, 2);
  effect.enrol(td, 9, true);
  assert.equal(effect.has(td), true);
  assert.deepEqual({ ...effect.items() }, {});
  assert.deepEqual(JSON.parse(JSON.stringify(effect.report(9).items)), { trained: 0, waiting: 0, waitingNow: 0 });
});

// Items of each arm whose errors fall from 20% by `drop` (and a little more
// or less for each item), confirmed on day 1.
function trial({ trained = 16, waiting = 16, trainedDrop = 0.1, waitingDrop = 0.02 } = {}) {
  const effect = effectMeasure();
  const enrol = (keys, drop, waits) => keys.forEach((key, i) => sequencePeriod(effect, key, 1, [100, 20], [100, Math.round(100 * (0.2 - drop)) + (i % 3) - 1], waits));
  enrol(drawn(false).slice(0, trained), trainedDrop, false);
  enrol(drawn(true).slice(0, waiting), waitingDrop, true);
  return effect;
}

test('trained items are compared with waiting ones: the difference in their change, with a 95% Welch t-interval', () => {
  const errors = measureNamed(trial().report(1 + DAYS), 'errors');
  assert.equal(errors.enough, true);
  assert.equal(errors.trained.n, 16);
  assert.equal(errors.waiting.n, 16);
  assert.ok(Math.abs(errors.trained.change - -0.1) < 0.01 && Math.abs(errors.waiting.change - -0.02) < 0.01, JSON.stringify(errors));
  const d = errors.difference;
  assert.deepEqual(JSON.parse(JSON.stringify(d)), JSON.parse(JSON.stringify(FT.stats.welchDifference(errors.trained.changes, errors.waiting.changes, FT.effect.CONFIDENCE))));
  assert.ok(Math.abs(d.difference - -0.08) < 0.01 && d.low < d.difference && d.difference < d.high && d.high < 0, JSON.stringify(d));
});

test('the thresholds are honest at small samples: 15 items on each side, 100 keystrokes before and after', () => {
  assert.equal(FT.effect.MIN_EACH, 15);
  assert.equal(FT.effect.MIN_KEYSTROKES, 100);
});

test('below 15 item-periods on either side there is not enough data yet, and no difference is given', () => {
  const errors = measureNamed(trial({ waiting: FT.effect.MIN_EACH - 1 }).report(1 + DAYS), 'errors');
  assert.equal(errors.enough, false);
  assert.equal(errors.difference, null);
  assert.equal(errors.waiting.n, FT.effect.MIN_EACH - 1);
});

test('an item counts once its two weeks are over, and only with enough of it seen before and after', () => {
  assert.equal(measureNamed(trial().report(DAYS), 'errors').trained.n, 0);
  const effect = effectMeasure();
  sequencePeriod(effect, drawn(false)[0], 1, [FT.effect.MIN_KEYSTROKES - 1, 2], [100, 5]);
  assert.equal(measureNamed(effect.report(1 + DAYS), 'errors').trained.n, 0);
});

test('a waiting item practised by choice during its period stays in the comparison (intention to treat), and is counted', () => {
  const effect = trial(), practised = drawn(true)[0];
  effect.observe(Object.assign(sequenceSeen(practised, [0, 0]), { targeted: { [practised]: 3 } }), 5);
  const waiting = measureNamed(effect.report(1 + DAYS), 'errors').waiting;
  assert.equal(waiting.n, 16);
  assert.equal(waiting.practised, 1);
  assert.equal(measureNamed(trial().report(1 + DAYS), 'errors').waiting.practised, 0);
});

// A held word (FT.words) practised by choice practises the waiting
// sequences inside it, as a word chosen for them would.
test('a waiting sequence inside a word trained as itself during its period is marked practised by you', () => {
  const effect = trial(), inside = drawn(true).find((k) => !k.includes(' '));
  effect.observe(Object.assign(sequenceSeen(inside, [0, 0]), { trainedWords: { ['x' + inside + 'x']: 2 } }), 5);
  assert.equal(measureNamed(effect.report(1 + DAYS), 'errors').waiting.practised, 1);
});

test('each side shows how much its items were practised: their keystrokes in chosen words over their period, per item', () => {
  const effect = trial({ trained: 16, waiting: 16 });
  drawn(false).slice(0, 16).forEach((key, i) => effect.observe({ ...sequenceSeen(key, [0, 0]), practice: { [key]: i % 2 ? 40 : 20 } }, 5));
  effect.observe({ ...sequenceSeen(drawn(true)[0], [0, 0]), practice: { [drawn(true)[0]]: 16 } }, 5);
  const errors = measureNamed(effect.report(1 + DAYS), 'errors');
  assert.equal(errors.trained.practice, 30);
  assert.equal(errors.waiting.practice, 1);
});

test('a slip pair’s practice is the presses of its intended key in its contrast words over its period, per item', () => {
  const effect = effectMeasure(), measured = { presses: { t: 40, l: 40 }, slips: {} };
  const enrol = (expected, waits) => effect.enrol({ kind: 'pair', expected, actual: 'z' }, 1, waits);
  const inContrastWords = (presses) => Object.fromEntries(Object.entries(presses).map(([expected, n]) => [FT.effect.itemKey.pair(expected, 'z'), n]));
  effect.observe(measured, 0);
  enrol('t', false); enrol('l', false); enrol('s', true);
  effect.observe({ ...measured, contrastPresses: inContrastWords({ t: 30, l: 10, s: 4 }) }, 5);
  effect.observe({ ...measured, contrastPresses: inContrastWords({ t: 30 }) }, 1 + DAYS);   // after the period
  const practice = (expected) => effect.items()[FT.effect.itemKey.pair(expected, 'z')].practice;
  assert.deepEqual([practice('t'), practice('l'), practice('s')], [30, 10, 4]);
  const slips = measureNamed(effect.report(1 + DAYS), 'slips');
  assert.equal(slips.trained.n, 2);
  assert.equal(slips.trained.practice, 20);
});

test('errors are compared on the sequences confirmed for errors, time on those confirmed as slower; one confirmed for both counts in both', () => {
  const effect = effectMeasure(), seen = [100, 20, 60, 6];
  [['ab', ['errors']], ['cd', ['time']], ['ef', ['errors', 'time']]].forEach(([key, reasons]) => sequencePeriod(effect, key, 1, seen, seen, false, reasons));
  const report = effect.report(1 + DAYS);
  assert.equal(measureNamed(report, 'errors').trained.n, 2);
  assert.equal(measureNamed(report, 'time').trained.n, 2);
});

test('the report counts the items trained and waiting, and those still waiting their turn', () => {
  const effect = trial({ trained: 3, waiting: 2 });
  sequencePeriod(effect, drawn(true)[5], DAYS, [100, 20], [100, 10], true);
  assert.deepEqual(JSON.parse(JSON.stringify(effect.report(1 + DAYS).items)), { trained: 3, waiting: 3, waitingNow: 1 });
  assert.deepEqual([...effect.waitingNow(1 + DAYS)], [FT.effect.itemKey.sequence(drawn(true)[5])]);
});

test('the sequences waiting their turn now are listed with the day their wait ends, not the slip pairs nor the trained', () => {
  const effect = effectMeasure();
  effect.enrol({ kind: 'sequence', key: 'bea', reasons: ['errors'] }, 3, true);
  effect.enrol({ kind: 'sequence', key: 'eau', reasons: ['errors'] }, 3, false);
  effect.enrol({ kind: 'pair', expected: 't', actual: 'd' }, 3, true);
  assert.deepEqual(JSON.parse(JSON.stringify(effect.waitingSequences(4))), [{ key: 'bea', until: 3 + DAYS }]);
  assert.deepEqual(JSON.parse(JSON.stringify(effect.waitingSequences(3 + DAYS))), []);
});

test('the measures survive serialisation', () => {
  const effect = trial(), again = FT.effect.create(JSON.parse(JSON.stringify(effect.toJSON())));
  assert.deepEqual(JSON.parse(JSON.stringify(again.report(1 + DAYS))), JSON.parse(JSON.stringify(effect.report(1 + DAYS))));
});
