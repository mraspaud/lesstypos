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
  assert.match(s.text, /accuracy \(first try\)\. With speed bursts on Mon and Thu only, the other days are 3 minutes shorter\.$/);
  assert.deepEqual(stepOf(accepted('bursts-twice-weekly', burstsAt(46)).programme, 'bursts').days, [1, 4]);
});

test('bursts under 1.15 times relaxed speed, or under 95% accuracy, keep their every day', () => {
  assert.equal(rule(burstsAt(45.6), 'bursts-twice-weekly'), undefined);
  assert.equal(rule(burstsAt(52, 0.949), 'bursts-twice-weekly'), undefined);
  assert.ok(rule(burstsAt(52, 0.95), 'bursts-twice-weekly'));
});

test('the bursts’ accuracy is their median: one or two rough exercises do not hold the suggestion back', () => {
  const rough = many(5, 'relaxed', { wpm: 40 }).concat([0.97, 0.97, 0.97, 0.8, 0.8].map((a) => entry('bursts', { wpm: 52, firstAttemptAccuracy: a })));
  assert.equal(rule(rough, 'bursts-twice-weekly').evidence.burstAccuracy, 0.97);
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

test('the targeted sentence counts in the singular and the plural', () => {
  const one = rule(twoExercises, 'more-targeted', { state: { targets: [weakTarget] } }).text;
  assert.match(one, /^1 sequence with more errors is in training, with 3 minutes of targeted practice: 5 minutes, 2 of them from relaxed practice, would give it more practice\.$/);
  const two = rule(twoExercises, 'more-targeted', { state: { targets: [weakTarget], contrastPairs: [tdPair, { expected: 'l', actual: 'n' }] } }).text;
  assert.match(two, /^2 slip pairs and 1 sequence with more errors are in training, .* would give them more practice\.$/);
  const noneFromRelaxed = rule(twoExercises, 'more-targeted', { state: { targets: [weakTarget, Object.assign({}, weakTarget, { key: 'oun' })] }, def: programme((d) => { stepOf(d, 'relaxed').minutes = 3; }) }).text;
  assert.match(noneFromRelaxed, /^2 sequences with more errors are in training, with 3 minutes of targeted practice: 5 minutes would give them more practice\.$/);
});

test('only slower sequences, or targeted practice of 5 minutes already, suggest nothing', () => {
  assert.equal(rule(twoExercises, 'more-targeted', { state: { targets: [slowTarget] } }), undefined);
  assert.equal(rule(twoExercises, 'more-targeted', { state: { targets: [weakTarget] }, def: programme((d) => { stepOf(d, 'targeted').minutes = 5; }) }), undefined);
});

// ---------- more prose ----------
// Relaxed practice at these accuracies (first try), and prose gap below each
// with some spread between exercises; keyPresses: each prose exercise's.
const RELAXED_ACCURACY = [0.99, 0.985, 0.995, 0.98, 0.99], SPREAD = [0.002, -0.003, 0.004, -0.004, 0.001];
const accuracies = (gap, n) => RELAXED_ACCURACY.slice(0, n).map((r, i) => +(r - gap + SPREAD[i]).toFixed(4));
const relaxedAt = (n = 5) => RELAXED_ACCURACY.slice(0, n).map((a) => entry('relaxed', { firstAttemptAccuracy: a }));
const proseAt = (gap, n = 5, keyPresses) => accuracies(gap, n).map((a) => entry('prose', Object.assign({ firstAttemptAccuracy: a }, keyPresses ? { keyPresses } : {})));
const proseBelowRelaxed = (gap, n = 5, keyPresses) => relaxedAt(n).concat(proseAt(gap, n, keyPresses));

test('prose credibly less accurate than relaxed practice, exercise by exercise, by more than half a point suggests 2 more minutes of prose', () => {
  const s = rule(proseBelowRelaxed(0.0125), 'more-prose');
  assert.ok(s.evidence.probability > 0.9 && s.evidence.probability < 0.99, String(s.evidence.probability));
  assert.equal(s.evidence.relaxedAccuracy.toFixed(4), '0.9880');
  assert.equal(s.evidence.proseAccuracy.toFixed(4), '0.9755');
  assert.deepEqual([s.evidence.prose, s.evidence.relaxed], [5, 5]);
  assert.match(s.text, /^Prose has 97\.5% accuracy \(first try\) against 98\.8% in relaxed practice, credibly lower \(probability 92%\)/);
  assert.equal(stepOf(accepted('more-prose', proseBelowRelaxed(0.0125)).programme, 'prose').minutes, 9);
});

test('a gap the spread between exercises leaves uncertain, or under half a point, suggests nothing', () => {
  assert.equal(rule(proseBelowRelaxed(0.011), 'more-prose'), undefined, 'probability 0.875 of more than half a point (0.906 of more than 0.4)');
  assert.equal(rule(proseBelowRelaxed(0.004), 'more-prose'), undefined);
  const uneven = relaxedAt().concat([0.985, 0.975, 0.99, 0.965, 0.98].map((a) => entry('prose', { firstAttemptAccuracy: a })));
  assert.equal(rule(uneven, 'more-prose'), undefined, '0.9 points on average, but uneven');
});

test('it takes 3 prose and 3 relaxed exercises long enough to compare, the last 5 of each; the warm-up’s easier words do not count', () => {
  assert.ok(rule(proseBelowRelaxed(0.02, 3), 'more-prose'));
  assert.equal(rule(proseBelowRelaxed(0.02, 2), 'more-prose'), undefined, 'two would be credible, but too few');
  const warmups = RELAXED_ACCURACY.map((a) => entry('warmup', { firstAttemptAccuracy: a })).concat(proseAt(0.015));
  assert.equal(rule(warmups, 'more-prose'), undefined);
  const short = proseBelowRelaxed(0.011).concat(many(5, 'prose', { firstAttemptAccuracy: 0.9, words: 20 }));
  assert.equal(rule(short, 'more-prose'), undefined, 'too short to compare');
  const older = proseAt(0.03).concat(proseBelowRelaxed(0.011));
  assert.equal(rule(older, 'more-prose'), undefined, 'only the last 5');
});

test('prose’s capitals and punctuation are named only when their presses cost credibly more errors than its other keys', () => {
  const worse = { e: [900, 9], T: [50, 5], ',': [50, 4] }, same = { e: [900, 18], T: [50, 1], ',': [50, 1] };
  const named = rule(proseBelowRelaxed(0.015, 5, worse), 'more-prose');
  assert.equal(named.evidence.capitalsAndPunctuation, true);
  assert.match(named.text, /: its capitals and punctuation cost more errors than its other keys, and 2 more minutes of prose would practise them\.$/);
  const unnamed = rule(proseBelowRelaxed(0.015, 5, same), 'more-prose');
  assert.equal(unnamed.evidence.capitalsAndPunctuation, false);
  assert.match(unnamed.text, /: 2 more minutes of prose would give it more practice\.$/);
  assert.doesNotMatch(unnamed.text, /capitals/);
  const twoWithCapitals = relaxedAt().concat(proseAt(0.015, 3, { e: [1000, 15] }), proseAt(0.015, 2, worse));
  assert.equal(rule(twoWithCapitals, 'more-prose').evidence.capitalsAndPunctuation, false, 'it takes 3 prose exercises with them');
});

test('an accuracy just under 100% is shown as over 99.9%, never 100%', () => {
  assert.equal(FT.fmt.accuracy(0.99996), '>99.9%');
  assert.equal(FT.fmt.accuracy(1), '100.0%');
  assert.equal(FT.fmt.accuracy(0.9755), '97.5%');
});

// ---------- a lighter day ----------
const lastTraining = (efforts, day = TODAY - 1) => efforts.map((effort) => entry('relaxed', { run: 'run-' + day, day, effort }));

test('a last training rated 4 or more on average suggests a lighter day: today only, without bursts and targeted practice', () => {
  const s = rule(lastTraining([4, 5, 3, null]), 'lighter-day');
  assert.equal(s.scope, 'today');
  assert.deepEqual(s.evidence, { rated: 3, meanEffort: 4, leftOut: ['bursts', 'targeted'] });
  assert.match(s.text, /^Your last training took effort 4\.0 on average over 3 rated exercises: a lighter day today would leave out speed bursts and targeted practice/);
  assert.match(rule(lastTraining([4]), 'lighter-day').text, /over 1 rated exercise:/);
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
  assert.equal(rule(lastTraining([5, 5, 5, 5], TODAY - 2).concat(lastTraining([3, 3], TODAY - 1)), 'lighter-day'), undefined, 'only the last training counts');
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
  const history = proseBelowRelaxed(0.015), records = handled(history, 'more-prose');
  assert.deepEqual(pendingRules(history, records), []);
  const later = (list) => list.map((h) => Object.assign(h, { startedAt: h.startedAt + 864e5 }));
  assert.deepEqual(pendingRules(history.concat(later(proseBelowRelaxed(0.015, 4))), records), []);
  assert.deepEqual(pendingRules(history.concat(later(proseBelowRelaxed(0.015))), records), ['more-prose']);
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
  const history = proseBelowRelaxed(0.015), records = handled(history, 'more-prose');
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
  const history = proseBelowRelaxed(0.015).concat(burstsAt(52), lastTraining([5, 5]));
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
  assert.equal(accepted('more-prose', proseBelowRelaxed(0.015), edited((d) => { stepOf(d, 'prose').enabled = false; })), null);
  assert.equal(accepted('more-prose', proseBelowRelaxed(0.015), edited((d) => { stepOf(d, 'prose').minutes = 29; })), null);
  assert.equal(accepted('bursts-twice-weekly', burstsAt(52), edited((d) => { stepOf(d, 'bursts').days = [2]; })), null);
  assert.equal(accepted('more-prose', proseBelowRelaxed(0)), null, 'no longer credible');
});

test('an accepted change only adds: a step the typist edited keeps what is more', () => {
  const def = accepted('more-targeted', twoExercises, { state: { targets: [weakTarget] }, def: programme((d) => { stepOf(d, 'targeted').minutes = 4.5; stepOf(d, 'relaxed').minutes = 9; }) }).programme;
  assert.deepEqual([stepOf(def, 'targeted').minutes, stepOf(def, 'relaxed').minutes], [5, 8.5]);
  const prose = accepted('more-prose', proseBelowRelaxed(0.015), { def: programme((d) => { stepOf(d, 'prose').minutes = 28; }) }).programme;
  assert.equal(stepOf(prose, 'prose').minutes, P.MAX_MINUTES);
});
