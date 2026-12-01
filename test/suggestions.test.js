'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: the daily training suggests changes from the typist's own
// evidence, each with its numbers and one sentence, and changes nothing
// until a suggestion is accepted: bursts on 2 days a week, more targeted
// time, more prose, and a lighter day after a demanding training.
const FT = load();
const P = FT.programme, S = FT.suggestions;

const TODAY = 20000;
// Exercise n of a day starts n seconds after 10:00, so later exercises start later.
const at = (day, n = 0) => new Date(1970, 0, 1 + day, 10, 0, n).getTime();
let made = 0;
// A history entry of an exercise; keys: [presses, first-try errors] of its key presses.
function entry(type, o = {}) {
  const keys = o.keys || [1000, 10];
  return Object.assign({ id: 'h' + (++made), type, startedAt: at(o.day == null ? TODAY - 1 : o.day, made), words: 100, wpm: 50,
    firstAttemptAccuracy: 1 - keys[1] / keys[0], effort: 2, keyPresses: { e: keys } }, o);
}
const many = (n, type, o) => Array.from({ length: n }, () => entry(type, o));
const programme = (change) => {
  const def = JSON.parse(JSON.stringify(P.DEFAULT));
  if (change) change(def);
  return def;
};
const stepOf = (def, type) => def.steps.find((s) => s.type === type);
const quiet = { targets: [], contrastPairs: [], lighterDay: null, resumable: false };
// What a suggestion is computed from: the history, the trainer's state, the saved programme and today.
const inputs = (history, o = {}) => ({ history, state: Object.assign({}, quiet, o.state), def: o.def || programme(), today: o.today || TODAY });
const suggest = (history, o) => plain(S.all(inputs(history, o)));
const rule = (history, name, o) => suggest(history, o).find((s) => s.rule === name);
// What accepting the rule now changes in the settings, or null.
const accepted = (name, history, o) => plain(S.accept(name, inputs(history, o)));

// ---------- bursts 2 days a week ----------
// Relaxed practice at 40 WPM, bursts at burstWpm.
const burstsAt = (burstWpm, accuracy = 0.97, counts = [5, 5]) => many(counts[0], 'relaxed', { wpm: 40 })
  .concat(many(counts[1], 'bursts', { wpm: burstWpm, firstAttemptAccuracy: accuracy }));

test('bursts 1.15 times relaxed speed or more, at 95% accuracy or more, suggest bursts on Monday and Thursday', () => {
  const s = rule(burstsAt(46), 'bursts-twice-weekly');
  assert.equal(s.scope, 'programme');
  assert.deepEqual(Object.keys(s.evidence).sort(), ['burstAccuracy', 'burstWpm', 'bursts', 'days', 'minutes', 'ratio', 'relaxed', 'relaxedWpm']);
  assert.deepEqual(s.evidence.days, [1, 4]);
  assert.equal(s.evidence.bursts, 5);
  assert.equal(s.evidence.ratio.toFixed(2), '1.15');
  assert.match(s.text, /1\.15×/);
  assert.match(s.text, /on Mon and Thu only, the other days are 3 minutes shorter/);
  assert.deepEqual(stepOf(accepted('bursts-twice-weekly', burstsAt(46)).programme, 'bursts').days, [1, 4]);
});

test('bursts under 1.15 times relaxed speed, or under 95% accuracy, keep their every day', () => {
  assert.equal(rule(burstsAt(45.6), 'bursts-twice-weekly'), undefined);
  assert.equal(rule(burstsAt(52, 0.949), 'bursts-twice-weekly'), undefined);
  assert.ok(rule(burstsAt(52, 0.95), 'bursts-twice-weekly'));
});

test('it takes 3 burst and 3 relaxed exercises among the last 5 of each', () => {
  assert.ok(rule(burstsAt(52, 0.97, [3, 3]), 'bursts-twice-weekly'));
  assert.equal(rule(burstsAt(52, 0.97, [2, 5]), 'bursts-twice-weekly'), undefined);
  assert.equal(rule(burstsAt(52, 0.97, [5, 2]), 'bursts-twice-weekly'), undefined);
  const olderSlow = many(5, 'bursts', { wpm: 40 }).concat(burstsAt(52));
  assert.equal(rule(olderSlow, 'bursts-twice-weekly').evidence.bursts, 5, 'only the last 5');
});

test('bursts already on some days, or switched off, are not suggested again', () => {
  assert.equal(rule(burstsAt(52), 'bursts-twice-weekly', { def: programme((d) => { stepOf(d, 'bursts').days = [2]; }) }), undefined);
  assert.equal(rule(burstsAt(52), 'bursts-twice-weekly', { def: programme((d) => { stepOf(d, 'bursts').enabled = false; }) }), undefined);
});

// ---------- more targeted time ----------
const weakTarget = { key: 'nt', stage: 'weak', due: false, state: 'weak', errors: true };
const slowTarget = { key: 'ts', stage: 'weak', due: false, state: 'hesitant', errors: false };
const tdPair = { expected: 't', actual: 'd', examples: [] };
const twoExercises = many(2, 'relaxed');

test('slip pairs or sequences with more errors in training, with targeted practice under 5 minutes, suggest 5, taken from relaxed practice', () => {
  for (const state of [{ contrastPairs: [tdPair] }, { targets: [weakTarget] }]) {
    const s = rule(twoExercises, 'more-targeted', { state });
    assert.ok(s, JSON.stringify(state));
    const def = accepted('more-targeted', twoExercises, { state }).programme;
    assert.deepEqual([stepOf(def, 'targeted').minutes, stepOf(def, 'relaxed').minutes], [5, 3]);
  }
  const s = rule(twoExercises, 'more-targeted', { state: { contrastPairs: [tdPair], targets: [weakTarget, slowTarget] } });
  assert.deepEqual(s.evidence, { pairs: 1, sequences: 1, minutes: 3, toMinutes: 5, fromRelaxed: 2 });
});

test('relaxed practice never drops under 3 minutes for it', () => {
  const s = rule(twoExercises, 'more-targeted', { state: { targets: [weakTarget] }, def: programme((d) => { stepOf(d, 'relaxed').minutes = 4; }) });
  assert.equal(s.evidence.fromRelaxed, 1);
  const def = accepted('more-targeted', twoExercises, { state: { targets: [weakTarget] }, def: programme((d) => { stepOf(d, 'relaxed').minutes = 4; }) }).programme;
  assert.deepEqual([stepOf(def, 'targeted').minutes, stepOf(def, 'relaxed').minutes], [5, 3]);
});

test('only slower sequences, or targeted practice of 5 minutes already, suggest nothing', () => {
  assert.equal(rule(twoExercises, 'more-targeted', { state: { targets: [slowTarget] } }), undefined);
  assert.equal(rule(twoExercises, 'more-targeted', { state: { targets: [weakTarget] }, def: programme((d) => { stepOf(d, 'targeted').minutes = 5; }) }), undefined);
});

// ---------- more prose ----------
// errors per 10,000 key presses, in prose and in the word exercises.
const proseAgainstWords = (proseErrors, wordErrors, presses = 10000, n = 5) =>
  many(n, 'relaxed', { keys: [presses, wordErrors] }).concat(many(n, 'prose', { keys: [presses, proseErrors] }));

test('prose credibly less accurate than the word exercises by at least half a point suggests 2 more minutes of prose', () => {
  const s = rule(proseAgainstWords(300, 150), 'more-prose');
  assert.ok(s.evidence.probability > 0.9);
  assert.equal(s.evidence.proseAccuracy, 0.97);
  assert.equal(s.evidence.wordAccuracy, 0.985);
  assert.match(s.text, /punctuation and capitals/);
  assert.equal(stepOf(accepted('more-prose', proseAgainstWords(300, 150)).programme, 'prose').minutes, 9);
});

test('a gap under half a point, or one the evidence does not make credible, suggests nothing', () => {
  assert.equal(rule(proseAgainstWords(190, 150), 'more-prose'), undefined);         // 0.4 points
  assert.equal(rule(proseAgainstWords(2, 1, 50), 'more-prose'), undefined);           // 2 points on few presses
  assert.ok(rule(proseAgainstWords(260, 150), 'more-prose'), '1.1 points on many presses');
});

test('it takes 3 prose and 3 word exercises (relaxed or warm-up), the last 5 of each', () => {
  assert.equal(rule(proseAgainstWords(300, 150, 10000, 2), 'more-prose'), undefined);
  const warmups = many(3, 'warmup', { keys: [10000, 150] }).concat(many(3, 'prose', { keys: [10000, 300] }));
  assert.equal(rule(warmups, 'more-prose').evidence.words, 3);
});

// ---------- a lighter day ----------
const lastTraining = (efforts, day = TODAY - 1) => efforts.map((effort) => entry('relaxed', { run: 'run-' + day, day, effort }));

test('a last training rated 4 or more on average suggests a lighter day: today only, without bursts and targeted practice', () => {
  const s = rule(lastTraining([4, 5, 3, null]), 'lighter-day');
  assert.equal(s.scope, 'today');
  assert.deepEqual(s.evidence, { rated: 3, meanEffort: 4, leftOut: ['bursts', 'targeted'] });
  assert.match(s.text, /leave out speed bursts and targeted practice/);
  const before = programme();
  assert.deepEqual(accepted('lighter-day', lastTraining([4, 5, 3, null]), { def: before }), { lighterDay: TODAY });
  assert.deepEqual(before, programme(), 'the saved programme is untouched');
  assert.deepEqual(plain(S.lighter(before).steps.filter((st) => st.enabled).map((st) => st.type)), ['warmup', 'relaxed', 'prose']);
});

test('a last training under 4, unrated, already trained today or already lighter today: no lighter day', () => {
  assert.equal(rule(lastTraining([4, 4, 3]), 'lighter-day'), undefined);
  assert.equal(rule(lastTraining([null, null]), 'lighter-day'), undefined);
  assert.equal(rule(lastTraining([5, 5]).concat(lastTraining([2], TODAY)), 'lighter-day'), undefined);
  assert.equal(rule(lastTraining([5, 5]), 'lighter-day', { state: { lighterDay: TODAY } }), undefined);
  assert.equal(rule(lastTraining([5, 5]).concat(entry('relaxed', { effort: 1 })), 'lighter-day').evidence.meanEffort, 5, 'exercises outside a training do not count');
  assert.equal(rule(lastTraining([5, 5], TODAY - 2).concat(lastTraining([2, 2], TODAY - 1)), 'lighter-day'), undefined, 'only the last training counts');
});

test('a lighter day is suggested only the day after a training or the day after that (design choice)', () => {
  assert.ok(rule(lastTraining([5, 5], TODAY - 1), 'lighter-day'));
  assert.ok(rule(lastTraining([5, 5], TODAY - 2), 'lighter-day'));
  assert.equal(rule(lastTraining([5, 5], TODAY - 3), 'lighter-day'), undefined);
});

test('no lighter day while today’s training can be resumed, it would change nothing, or would leave nothing', () => {
  assert.equal(rule(lastTraining([5, 5]), 'lighter-day', { state: { resumable: true } }), undefined);
  const without = programme((d) => { stepOf(d, 'bursts').enabled = false; stepOf(d, 'targeted').enabled = false; });
  assert.equal(rule(lastTraining([5, 5]), 'lighter-day', { def: without }), undefined, 'nothing to leave out');
  const only = programme((d) => d.steps.forEach((st) => { st.enabled = ['bursts', 'targeted'].includes(st.type); }));
  assert.equal(rule(lastTraining([5, 5]), 'lighter-day', { def: only }), undefined, 'nothing would be left');
});

test('a lighter day names what it leaves out of today’s run', () => {
  const s = rule(lastTraining([5, 5]), 'lighter-day', { def: programme((d) => { stepOf(d, 'bursts').days = [1]; }) });
  assert.deepEqual(s.evidence.leftOut, ['targeted']);
  assert.match(s.text, /leave out targeted practice,/);
});

// ---------- dismissing and accepting: until there is new evidence ----------
const handled = (history, name, o, records = []) => S.handled(records, rule(history, name, o));
const pendingRules = (history, records, o) => plain(S.pending(S.all(inputs(history, o)), records).map((s) => s.rule));

test('dismissed bursts stay hidden until the last 5 bursts and the last 5 relaxed exercises all came after', () => {
  const history = burstsAt(52), records = handled(history, 'bursts-twice-weekly');
  assert.deepEqual(pendingRules(history, records), []);
  const fourMore = history.concat(burstsAt(52, 0.97, [4, 4]).map((h) => Object.assign(h, { startedAt: h.startedAt + 864e5 })));
  assert.deepEqual(pendingRules(fourMore, records), [], 'one of each window is still from before');
  const fiveMore = history.concat(burstsAt(52).map((h) => Object.assign(h, { startedAt: h.startedAt + 864e5 })));
  assert.deepEqual(pendingRules(fiveMore, records), ['bursts-twice-weekly']);
});

test('dismissed prose stays hidden until the last 5 prose and the last 5 relaxed exercises all came after', () => {
  const history = proseAgainstWords(300, 150), records = handled(history, 'more-prose');
  assert.deepEqual(pendingRules(history, records), []);
  const later = (list) => list.map((h) => Object.assign(h, { startedAt: h.startedAt + 864e5 }));
  assert.deepEqual(pendingRules(history.concat(later(proseAgainstWords(300, 150, 10000, 4))), records), []);
  assert.deepEqual(pendingRules(history.concat(later(proseAgainstWords(300, 150))), records), ['more-prose']);
});

test('dismissed targeted time stays hidden, whatever is typed, until a new slip pair or sequence with more errors joins training', () => {
  const nt = { state: { targets: [weakTarget], contrastPairs: [tdPair] } }, records = handled(twoExercises, 'more-targeted', nt);
  assert.deepEqual(pendingRules(twoExercises.concat(many(3, 'relaxed', { day: TODAY })), records, nt), []);
  assert.deepEqual(pendingRules(twoExercises, records, { state: { targets: [weakTarget] } }), [], 'one left training');
  const oun = Object.assign({}, weakTarget, { key: 'oun' });
  assert.deepEqual(pendingRules(twoExercises, records, { state: { targets: [weakTarget, oun], contrastPairs: [tdPair] } }), ['more-targeted']);
  assert.deepEqual(pendingRules(twoExercises, records, { state: { targets: [weakTarget], contrastPairs: [tdPair, { expected: 'l', actual: 'n' }] } }), ['more-targeted']);
});

test('a dismissed lighter day stays hidden for the training it is about', () => {
  const history = lastTraining([5, 5], TODAY - 1), records = handled(history, 'lighter-day');
  assert.deepEqual(pendingRules(history, records), []);
  assert.deepEqual(pendingRules(history, records, { today: TODAY + 1 }), [], 'the next day, about the same training');
  const another = history.concat(lastTraining([5, 4], TODAY));
  assert.deepEqual(pendingRules(another, records, { today: TODAY + 1 }), ['lighter-day']);
});

test('an accepted suggestion is not suggested again on the same evidence, so accepting twice adds nothing', () => {
  const history = proseAgainstWords(300, 150), records = handled(history, 'more-prose');
  const longer = accepted('more-prose', history).programme;
  assert.ok(rule(history, 'more-prose', { def: longer }), 'the rule alone would still hold');
  assert.deepEqual(pendingRules(history, records, { def: longer }), []);
});

test('one record per rule, the latest', () => {
  const history = burstsAt(52), first = handled(history, 'bursts-twice-weekly');
  const later = history.concat(burstsAt(52).map((h) => Object.assign(h, { startedAt: h.startedAt + 864e5 })));
  const records = S.handled(first, rule(later, 'bursts-twice-weekly'));
  assert.equal(records.length, 1);
  assert.deepEqual(pendingRules(later, records), []);
});

// ---------- nothing by itself ----------
test('suggesting changes nothing: the same evidence gives the same suggestions, and the history and programme are left as they were', () => {
  const history = proseAgainstWords(300, 150).concat(burstsAt(52), lastTraining([5, 5]));
  const def = programme(), state = Object.assign({}, quiet, { targets: [weakTarget] });
  const before = JSON.stringify([history, def, state]);
  const first = suggest(history, { def, state });
  assert.deepEqual(first.map((s) => s.rule), ['bursts-twice-weekly', 'more-targeted', 'more-prose', 'lighter-day']);
  assert.deepEqual(suggest(history, { def, state }), first);
  assert.equal(JSON.stringify([history, def, state]), before);
  S.accept(first[0].rule, inputs(history, { def, state }));
  assert.equal(JSON.stringify(def), JSON.stringify(programme()), 'accepting returns a new programme');
});

// ---------- accepting what still applies ----------
test('a suggestion accepted after the programme was edited applies only if its rule still holds on the edited programme', () => {
  const edited = (change) => ({ def: programme(change) });
  const targeted = { state: { targets: [weakTarget] } };
  assert.equal(accepted('more-targeted', twoExercises, Object.assign(edited((d) => { stepOf(d, 'targeted').minutes = 8; }), targeted)), null);
  assert.equal(accepted('more-targeted', twoExercises, Object.assign(edited((d) => { stepOf(d, 'targeted').enabled = false; }), targeted)), null);
  assert.equal(accepted('more-prose', proseAgainstWords(300, 150), edited((d) => { stepOf(d, 'prose').enabled = false; })), null);
  assert.equal(accepted('more-prose', proseAgainstWords(300, 150), edited((d) => { stepOf(d, 'prose').minutes = 29; })), null);
  assert.equal(accepted('bursts-twice-weekly', burstsAt(52), edited((d) => { stepOf(d, 'bursts').days = [2]; })), null);
  assert.equal(accepted('more-prose', proseAgainstWords(300, 300)), null, 'no longer credible');
});

test('an accepted change only adds: a step the typist edited keeps what is more', () => {
  const def = accepted('more-targeted', twoExercises, { state: { targets: [weakTarget] }, def: programme((d) => { stepOf(d, 'targeted').minutes = 4.5; stepOf(d, 'relaxed').minutes = 9; }) }).programme;
  assert.deepEqual([stepOf(def, 'targeted').minutes, stepOf(def, 'relaxed').minutes], [5, 8.5]);
  const prose = accepted('more-prose', proseAgainstWords(300, 150), { def: programme((d) => { stepOf(d, 'prose').minutes = 28; }) }).programme;
  assert.equal(stepOf(prose, 'prose').minutes, P.MAX_MINUTES);
});
