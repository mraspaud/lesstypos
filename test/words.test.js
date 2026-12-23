'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { near } = require('./helpers/assert');
const { gauss, randomWords } = require('./helpers/model');

// Functionality: words you stumble on. A word is judged against what its
// letter sequences predict (FT.words), so a word can be flagged when its
// difficulty is spread over sequences none of which stands out alone.

const FT = load();

// Timing records (FT.timing.extract's shape) of words typed one after the
// other, each followed by a space. keystroke(word, pos) → { err, logRatio }
// for its letters; clean and on time otherwise.
function typedRecords(words, keystroke = () => ({})) {
  const records = [];
  let text = '';
  words.forEach((word, wordIndex) => {
    Array.from(word + ' ').forEach((ch, pos) => {
      const k = pos < word.length ? keystroke(word, pos) : {};
      const err = k.err || 0;
      records.push({ ch, ctx: text.slice(-3), word, wordIndex, pos, t: 1000 + records.length * 100, err, clean: !err,
        logRatio: err ? undefined : k.logRatio || 0, wordInitial: pos === 0 });
      text += ch;
    });
  });
  return records;
}
const everyWord = () => true;

test('a word is known case-folded, without the punctuation around it, and only with 4 letters or more', () => {
  assert.equal(FT.words.keyOf('Beautiful,'), 'beautiful');
  assert.equal(FT.words.keyOf('“Can’t'), "can't");
  assert.equal(FT.words.keyOf('(well-known)'), 'well-known');
  assert.equal(FT.words.keyOf('The'), null);
  assert.equal(FT.words.keyOf('...'), null);
});

test('a text sought among the words is folded as words are known, even short of a word', () => {
  assert.equal(FT.words.fold('Can’t'), "can't");
  assert.equal(FT.words.fold('BEA'), 'bea');
});

test('each occurrence of a word holds the keystrokes of its letters, not its separator nor its punctuation', () => {
  const found = plain(FT.words.occurrences(typedRecords(['Water,', 'the', 'water']), everyWord));
  assert.deepEqual(found.map((o) => [o.key, o.letters.map((r) => r.ch).join('')]), [['water', 'Water'], ['water', 'water']]);
});

test('a word not counted (skipped) has no occurrence, nor does a letter never typed', () => {
  const records = typedRecords(['house', 'mouse']);
  records[2].t = null;
  const found = plain(FT.words.occurrences(records, (wordIndex) => wordIndex === 0));
  assert.deepEqual(found.map((o) => o.letters.map((r) => r.ch).join('')), ['hose']);
});

// Functionality: the expected cost of an occurrence, from the sequence
// model's judgement of each keystroke's contexts (FT.judgement): the chance
// of a first-try error somewhere in the word, and the time of each clean
// keystroke against its context's.
// A judgement of these contexts, each { mu, errorRate, latN }, the rest
// untimed; typed: how many keystrokes each context holds in all (raw).
function judged(contexts, { typed = {}, globalRate = 0.02 } = {}) {
  const all = Object.fromEntries(Object.entries(contexts).map(([key, c]) => [key, { key, latN: 100, errorRate: 0, mu: 0, ...c }]));
  return { evaluation: { get: (k) => all[k], global: { rate: globalRate } }, rawCount: (k) => typed[k] ?? 1000 };
}
// The cost of a word typed after "the" (too short to be judged itself).
const costOf = (words, keystroke, { evaluation, rawCount }, ownCount = 0) => {
  const [occurrence] = FT.words.occurrences(typedRecords(['the', ...words], keystroke), everyWord);
  return plain(FT.words.cost(occurrence.letters, FT.words.predictor(evaluation, { minN: 8, rawCount }), ownCount));
};

test('an occurrence is expected to hold an error with the chance that any of its keystrokes slips', () => {
  const model = judged({ ' w': { errorRate: 0.1 }, wa: { errorRate: 0.2 }, at: { errorRate: 0.1 }, te: { errorRate: 0.1 }, er: { errorRate: 0.1 } });
  const cost = costOf(['water'], () => ({}), model);
  near(cost.expectedError, 1 - 0.9 * 0.8 * 0.9 * 0.9 * 0.9);
  assert.equal(cost.error, 0);
});

// Every letter of "water" (after "the") predicted alike.
const WATER = { ' w': {}, wa: {}, at: {}, te: {}, er: {} };

test('an occurrence with errors counts one error, however many of its keystrokes slipped', () => {
  const model = judged(WATER);
  assert.equal(costOf(['water'], (w, pos) => ({ err: pos > 2 ? 1 : 0 }), model).error, 1);
});

// Design choice: an occurrence is timed once, by the mean of its clean
// keystrokes, as it is one trial for its errors: the keystrokes of one
// occurrence need not vary independently (a word typed in a slow moment is
// slow throughout).
test('an occurrence is timed once: the mean of its clean keystrokes’ log time ratios less their contexts’', () => {
  const model = judged({ ' w': { mu: 0.1 }, wa: { mu: -0.2 }, at: { mu: 0 }, te: { mu: 0.3 }, er: { mu: 0 } });
  const cost = costOf(['water'], (w, pos) => (pos >= 3 ? { err: 1 } : { logRatio: 0.5 }), model);
  const mean = ((0.5 - 0.1) + (0.5 + 0.2) + 0.5) / 3;
  assert.equal(cost.latencyCount, 1);
  near(cost.latencySum, mean);
  near(cost.latencySquares, mean ** 2);
});

test('an occurrence without a clean keystroke is not timed', () => {
  const cost = costOf(['water'], () => ({ err: 1 }), judged(WATER));
  assert.equal(cost.latencyCount, 0);
  assert.equal(cost.latencySum, 0);
});

// As the sequence model trims each context's keystrokes (Van Selst &
// Jolicoeur 1994, FT.evidence), here among the keystrokes of an occurrence,
// on their ratios to their contexts' (design choice: an occurrence is the
// unit of time). So, as for sequences, one long pause is an outlier, not
// the word's time.
test('a keystroke far slower than the others of its occurrence is trimmed as an outlier', () => {
  const residuals = [0.02, -0.03, 0.01, 0, Math.log(4)];
  const cost = costOf(['water'], (w, pos) => ({ logRatio: residuals[pos] }), judged(WATER));
  near(cost.latencySum, 0);
});

test('a keystroke is predicted from its longest context with enough timed keystrokes', () => {
  const model = judged({ ...WATER, wat: { errorRate: 0.3, latN: 5 }, at: { errorRate: 0.1, mu: 0.2 } });
  const cost = costOf(['water'], (w, pos) => ({ logRatio: pos === 2 ? 0.2 : 0 }), model);
  near(cost.expectedError, 0.1);
  near(cost.latencySum, 0);
});

// Design choice: a word is judged against what its letters predict, so an
// occurrence counts only once the model can predict each of its letters
// (a new typist's first exercise has nothing to predict from).
test('an occurrence with a letter the model cannot predict yet has no cost', () => {
  const { er, ...unknownR } = WATER;
  assert.equal(costOf(['water'], () => ({}), judged({ ...unknownR, r: { latN: 7 } })), null);
});

// Design choice: a context made up mostly of the word itself would predict
// the word from its own typing and hide its difficulty, so a keystroke is
// predicted from a shorter context while the word's occurrences so far are
// over a quarter of the context's keystrokes.
test('a context made up mostly of the word’s own occurrences gives way to a shorter one', () => {
  const contexts = { ' a': {}, au: {}, aut: { errorRate: 0.4 }, ut: { errorRate: 0.1 }, to: {} };
  const typed = { aut: 30, ut: 1000 };
  const auto = (ownCount) => costOf(['auto'], () => ({}), judged(contexts, { typed, globalRate: 0 }), ownCount).expectedError;
  near(auto(7), 0.4);
  near(auto(8), 0.1);
});

test('a context the word holds twice counts the word’s keystrokes in it twice', () => {
  const contexts = { ' p': {}, po: {}, os: {}, se: {}, es: {}, ss: { errorRate: 0.4 }, s: { errorRate: 0.1 } };
  const cost = costOf(['possess'], () => ({}), judged(contexts, { typed: { ss: 40 }, globalRate: 0 }), 6);
  near(cost.expectedError, 1 - 0.9 ** 2);
});

test('a context the word holds twice over, overlapping, counts the word’s keystrokes in it twice', () => {
  const contexts = { ' b': {}, ba: {}, aa: { errorRate: 0.4 }, a: { errorRate: 0.1 } };
  const cost = costOf(['baaa'], () => ({}), judged(contexts, { typed: { aa: 40 }, globalRate: 0 }), 6);
  near(cost.expectedError, 1 - 0.9 ** 2);
});

test('the first letter is predicted from the context with the space before it, never from the letter alone', () => {
  const contexts = { ...WATER, ' w': { errorRate: 0.3 }, w: { errorRate: 0.1 } };
  const cost = costOf(['water'], () => ({}), judged(contexts, { typed: { ' w': 10 }, globalRate: 0 }), 100);
  near(cost.expectedError, 0.3);
});

// Functionality: the evidence of each word, kept per local day (bounded,
// derived from the exercises, so a rebuild gives it again).
const CFG = FT.model.DEFAULTS;
// Predicts every keystroke alike: errorRate, mu 0; records each ownCount asked.
const flatPrediction = (errorRate, asked = []) => (record, ownCount) => { asked.push(ownCount); return { errorRate, mu: 0 }; };
const ingestDay = (state, words, day, { keystroke, predict = flatPrediction(0.01), session = day } = {}) =>
  FT.words.ingest(state, typedRecords(words, keystroke), { day, session, counted: everyWord }, CFG, predict);
const dayTallies = (state, key) => plain(state.words[key].days);

test('a word keeps each day’s occurrences, those with an error, the errors expected and its timing', () => {
  const st = FT.words.emptyState();
  ingestDay(st, ['water', 'house', 'water'], 3, { keystroke: (w, pos) => (w === 'water' && pos === 1 ? { err: 1 } : { logRatio: 0.1 }) });
  ingestDay(st, ['water'], 3, { session: 4 });
  const [day] = dayTallies(st, 'water');
  assert.equal(day.day, 3);
  assert.equal(day.n, 3);
  assert.equal(day.errors, 2);
  near(day.expected, 3 * (1 - 0.99 ** 5));
  assert.equal(day.latencyCount, 3);
  near(day.latencySum, 0.2);
});

test('an exercise dated before the latest day joins the latest day: days only move forward', () => {
  const st = FT.words.emptyState();
  ingestDay(st, ['water'], 5);
  ingestDay(st, ['water'], 4);
  assert.deepEqual(dayTallies(st, 'water').map((d) => [d.day, d.n]), [[5, 2]]);
});

test('a keystroke is predicted knowing how often the word was typed before the exercise', () => {
  const st = FT.words.emptyState(), asked = [];
  ingestDay(st, ['water', 'water'], 1);
  ingestDay(st, ['water'], 2, { predict: flatPrediction(0.01, asked) });
  assert.deepEqual([...new Set(asked)], [2]);
});

test('a word keeps its latest 30 days apart; older days are merged into one tally with their sums', () => {
  const st = FT.words.emptyState();
  for (let day = 1; day <= 32; day++) ingestDay(st, ['water', 'water'], day, { keystroke: (w, pos) => ({ err: day <= 2 && pos === 0 ? 1 : 0 }) });
  const word = plain(st.words.water);
  assert.equal(word.days.length, 30);
  assert.equal(word.days[0].day, 3);
  assert.equal(word.old.n, 4);
  assert.equal(word.old.errors, 4);
  near(word.old.day, 1.5);
});

test('a word state survives storage, compactly', () => {
  const st = FT.words.emptyState();
  ingestDay(st, ['water', 'house'], 1, { keystroke: () => ({ logRatio: 0.123456789123 }) });
  ingestDay(st, ['water'], 2);
  const stored = JSON.parse(JSON.stringify(FT.words.pack(st)));
  assert.ok(JSON.stringify(stored).length < JSON.stringify(st).length / 2);
  const back = FT.words.unpack(stored);
  assert.deepEqual(plain(FT.words.pack(back)), stored);
  near(back.words.water.days[0].latencySum, st.words.water.days[0].latencySum, 1e-8);
});

// Functionality: the judgement of words, against what their letters
// predict, with the safeguards of the sequences': credible and large enough
// to matter (FT.model's margins), replicated on 2 separate days, each with 2
// occurrences or more (design choice: words repeat less than sequences),
// within a posterior FDR set of words alone, and only with minN
// occurrences or more.
// Every keystroke slips with chance 3% and takes its context's time, with noise.
const NOISE = { p: 0.03, log: 0 };
// Days of typing: on each, `count` words drawn from `vocabulary`; each
// keystroke as `keystroke(word)` says ({ p, log }, its log time ratio with
// normal noise of spread `noise`), NOISE otherwise; the model predicting
// NOISE exactly. Returns the word state.
function typeDays({ vocabulary, count = 400, days = 10, seed = 1, keystroke = () => NOISE, noise = 0.25, dayOf = (i) => i + 1, state = FT.words.emptyState() }) {
  const rng = FT.rng(seed);
  for (let i = 0; i < days; i++) {
    const words = Array.from({ length: count }, () => vocabulary[Math.floor(rng() * vocabulary.length)]);
    const typed = (w) => { const k = keystroke(w); return { err: rng() < k.p ? 1 : 0, logRatio: k.log + noise * gauss(rng) }; };
    FT.words.ingest(state, typedRecords(words, typed), { day: dayOf(i), session: i + 1, counted: everyWord }, CFG, flatPrediction(NOISE.p));
  }
  return state;
}
const judgedWords = (state) => Object.values(FT.words.evaluate(state, CFG, state.lastDay).all);
const flaggedWords = (state) => judgedWords(state).filter((w) => w.weak || w.hesitant).map((w) => w.key);
const NOISE_WORDS = randomWords(FT, 150, 7).filter((w) => w.length >= 4);
const HARD = { p: 0.12, log: 0 }, SLOW = { p: 0.03, log: 0.4 };
const oneHardWord = (hard, how) => (w) => (w === hard ? how : NOISE);

test('words typed as their letters predict, over many seeds, are about never flagged', () => {
  const flagged = [1, 2, 3, 4, 5].flatMap((seed) => flaggedWords(typeDays({ vocabulary: NOISE_WORDS, seed })));
  assert.ok(flagged.length <= 1, JSON.stringify(flagged));
});

test('among words typed as predicted, one with more errors than its letters predict is flagged for its errors', () => {
  const state = typeDays({ vocabulary: [...NOISE_WORDS, 'beautiful'], keystroke: oneHardWord('beautiful', HARD) });
  assert.deepEqual(flaggedWords(state), ['beautiful']);
  const word = FT.words.evaluate(state, CFG, state.lastDay).get('beautiful');
  assert.equal(word.state, 'weak');
  assert.ok(word.errorRate > word.parentErrorRate * 1.25);
});

test('among words typed as predicted, one slower than its letters predict is flagged for its time', () => {
  const state = typeDays({ vocabulary: [...NOISE_WORDS, 'beautiful'], keystroke: oneHardWord('beautiful', SLOW) });
  assert.deepEqual(flaggedWords(state), ['beautiful']);
  const word = FT.words.evaluate(state, CFG, state.lastDay).get('beautiful');
  assert.equal(word.state, 'hesitant');
  // its time as typed (×1.49), shrunk toward its letters' by the normal model
  assert.ok(word.latRel > 1.25 && word.latRel < Math.exp(0.4) + 0.05, String(word.latRel));
});

test('a hard word typed on a single day is not yet confirmed, however often it was typed', () => {
  const state = typeDays({ vocabulary: [...NOISE_WORDS, 'beautiful'], keystroke: oneHardWord('beautiful', HARD), dayOf: () => 1 });
  const word = FT.words.evaluate(state, CFG, 1).get('beautiful');
  assert.equal(word.state, 'emerging');
  assert.deepEqual(plain(word.unconfirmed), { errors: 'days', time: null });
});

// Words typed cleanly beside "beautiful", every day of these tests.
const OTHERS = ['water', 'house', 'people', 'little', 'should', 'think', 'great', 'where'];
// A day of "beautiful", typed `times` times as `keystroke` says, among OTHERS typed cleanly.
const beautifulAmongOthers = (state, day, times, keystroke, predict) =>
  ingestDay(state, [...OTHERS, ...Array(times).fill('beautiful')], day, { keystroke: (w, pos) => (w === 'beautiful' ? keystroke(w, pos) : {}), predict });
const alwaysWrong = () => ({ err: 1 });

test('a day counts towards replication with 2 occurrences of the word or more, not with 1', () => {
  const daysOf = (times) => {
    const state = typeDays({ vocabulary: NOISE_WORDS, count: 100, days: 12 });
    for (let day = 13; day <= 22; day++) beautifulAmongOthers(state, day, times, alwaysWrong, flatPrediction(NOISE.p));
    return FT.words.evaluate(state, CFG, 22).get('beautiful');
  };
  const onceADay = daysOf(1);
  assert.equal(onceADay.errDays, 0);
  assert.equal(onceADay.state, 'emerging');
  assert.equal(daysOf(2).state, 'weak');
});

test('days merged into the old tally still count towards replication', () => {
  const state = FT.words.emptyState();
  for (let day = 1; day <= 32; day++) beautifulAmongOthers(state, day, day <= 2 ? 2 : 1, alwaysWrong);
  assert.equal(state.words.beautiful.days[0].day, 3);
  assert.equal(FT.words.evaluate(state, CFG, 32).get('beautiful').errDays, 2);
});

// Functionality: a word is judged against its letters' prediction as the
// other words bear it out (design choice, as a sequence is judged against
// its parent's estimate without its own typing): the errors predicted are
// scaled by the other words' errors over theirs, and the time is centred on
// the other words' time against their letters, overall and on each day. So
// what the prediction misses for all words alike flags no word.
test('when every word is slower than its letters predict, by the same, none is judged slower', () => {
  const state = typeDays({ vocabulary: NOISE_WORDS, keystroke: () => ({ p: 0.03, log: 0.2 }) });
  assert.deepEqual(flaggedWords(state), []);
});

test('when every word slips more than its letters predict, by the same, none is judged to have more errors', () => {
  const state = typeDays({ vocabulary: NOISE_WORDS, keystroke: () => ({ p: 0.06, log: 0 }) });
  assert.deepEqual(flaggedWords(state), []);
});

test('the errors a word is expected to make, as shown, are its letters’ prediction as the other words bear it out', () => {
  const state = typeDays({ vocabulary: NOISE_WORDS, keystroke: () => ({ p: 0.06, log: 0 }) });
  const [key] = NOISE_WORDS, predicted = state.words[key].days.reduce((sum, t) => sum + t.expected, 0);
  const { typed } = FT.words.evaluate(state, CFG, state.lastDay).get(key);
  assert.ok(typed.expected > 1.5 * predicted, `${typed.expected} against ${predicted} predicted`);
  near(typed.expected / typed.errors, 1, 0.25);
});

test('a day counts as slower only when the word was slower against its letters than the other words that day', () => {
  const state = FT.words.emptyState();
  for (let day = 1; day <= 6; day++) {
    ingestDay(state, [...OTHERS, 'beautiful', 'beautiful'], day, { keystroke: (w) => ({ logRatio: w === 'beautiful' || day > 3 ? 0.5 : 0 }) });
  }
  const word = FT.words.evaluate(state, CFG, 6).get('beautiful');
  assert.equal(word.latDays, 3);
});

test('a word typed fewer than minN times is not judged, whatever its errors', () => {
  const state = FT.words.emptyState();
  for (let day = 1; day <= 3; day++) beautifulAmongOthers(state, day, 2, alwaysWrong);
  const word = FT.words.evaluate(state, CFG, 3).get('beautiful');
  assert.equal(word.state, 'insufficient');
  assert.equal(word.weak || word.hesitant, false);
});

// How often FT.stats.betaCdf, the costly part of judging errors, runs in f.
function betaTailsIn(f) {
  const betaCdf = FT.stats.betaCdf;
  let calls = 0;
  FT.stats.betaCdf = (...args) => { calls++; return betaCdf(...args); };
  try { f(); } finally { FT.stats.betaCdf = betaCdf; }
  return calls;
}

test('words typed exactly as their letters predict take the same time against them, short or long', () => {
  const rng = FT.rng(8), letters = 'abcdefghijklmnopqrstuvwxyz';
  const wordOf = (length) => Array.from({ length }, () => letters[Math.floor(rng() * letters.length)]).join('');
  const short = Array.from({ length: 40 }, () => wordOf(4)), long = Array.from({ length: 40 }, () => wordOf(12));
  const state = typeDays({ vocabulary: [...short, ...long], keystroke: () => ({ p: 0.01, log: 0 }), noise: 0.35 });
  const evaluation = FT.words.evaluate(state, CFG, state.lastDay);
  const meanTime = (words) => FT.stats.mean(words.map((w) => evaluation.get(w).latRel));
  near(meanTime(short), meanTime(long), 0.015);
});

test('a word typed fewer than minN times is not weighed for a deficit until its figures are asked for', () => {
  const state = FT.words.emptyState();
  for (let day = 1; day <= 3; day++) beautifulAmongOthers(state, day, 2, alwaysWrong);
  assert.equal(betaTailsIn(() => FT.words.evaluate(state, CFG, 3)), 0);
  const why = FT.words.explain(state, CFG, FT.words.evaluate(state, CFG, 3), 'beautiful');
  assert.equal(why.state, 'insufficient');
  assert.ok(why.pWorse > 0.5, String(why.pWorse));
  assert.ok(why.errorRate > why.parentErrorRate);
});

// Design choice: the evidence of a word typed fewer than minN times, none
// of it in the 30 days before the latest, is let go: it would need minN
// occurrences more to be judged, and by then such old typing weighs little
// (recency).
test('a word typed fewer than minN times and not for over 30 days is let go, unless it is in training', () => {
  const state = FT.words.emptyState();
  ingestDay(state, ['beautiful', 'house', 'house', 'house', 'house', 'house', 'house', 'house', 'house'], 1);
  ingestDay(state, ['water'], 1);
  state.words.water.stage = { name: 'improving' };
  ingestDay(state, ['people'], 31);
  assert.ok('beautiful' in state.words);
  ingestDay(state, ['people'], 32);
  assert.deepEqual(Object.keys(state.words).sort(), ['house', 'people', 'water']);
});

// Design choice: the prior strength of the error rates is held to at most
// 50 occurrences; the method of moments puts it above when most words
// are as their letters predict, so in effect it is fixed at 50, chosen for
// power (tools/word_simulation.js compares others, given in its place).
test('the error rates of words are judged with a prior strength of 50 occurrences, or another given for comparison', () => {
  const state = typeDays({ vocabulary: NOISE_WORDS, count: 200, days: 3 });
  assert.equal(FT.words.evaluate(state, CFG, 3).hyper.kappa, 50);
  assert.equal(FT.words.evaluate(state, CFG, 3, { kappa: { fallback: 20, unbounded: 20, min: 10, max: 20 } }).hyper.kappa, 20);
});

test('the words flagged keep a posterior FDR of at most 5% of each kind', () => {
  const mild = Object.fromEntries(NOISE_WORDS.slice(0, 40).map((w, i) => [w, { p: 0.03 + 0.002 * i, log: 0.01 * (i % 20) }]));
  const state = typeDays({ vocabulary: NOISE_WORDS, keystroke: (w) => mild[w] || NOISE, seed: 3 });
  const words = judgedWords(state);
  for (const [flag, p] of [['weak', 'pWorseMatters'], ['hesitant', 'pSlowerMatters']]) {
    const flagged = words.filter((w) => w[flag]);
    assert.ok(flagged.length >= 1, flag);
    assert.ok(flagged.reduce((s, w) => s + 1 - w[p], 0) / flagged.length <= 0.05, flag);
  }
});

// Days of typing fed to the sequence model and to the words, each word
// predicted by the model as it stood before the day; on each, `count` words
// of `vocabulary`, with "beautiful" every 100th; its keystrokes slip with
// chance hardP, the others' with 1%, each occurrence's keystrokes sharing an offset of spread occurrenceSd (a word
// typed in a slow moment is slow throughout); skew: 1 draws the words
// uniformly, more draws the first ones more often, as a text's commonest
// words are.
function typeDaysWithModel({ seed, hardP = 0.01, days = 10, vocabulary = NOISE_WORDS, count = 400, skew = 1, occurrenceSd = 0 }) {
  const model = FT.model.create(), state = FT.words.emptyState(), rng = FT.rng(seed);
  let offset = 0;
  const keystroke = (w, pos) => {
    if (pos === 0 && occurrenceSd) offset = occurrenceSd * gauss(rng);
    return { err: rng() < (w === 'beautiful' ? hardP : 0.01) ? 1 : 0, logRatio: offset + 0.25 * gauss(rng) };
  };
  for (let day = 1; day <= days; day++) {
    const words = Array.from({ length: count }, (_, i) => (i % 100 === 50 ? 'beautiful' : vocabulary[Math.floor(rng() ** skew * vocabulary.length)]));
    const records = typedRecords(words, keystroke);
    const predict = FT.words.predictor(model.evaluate({ day }), { minN: CFG.minN, rawCount: model.rawCount });
    FT.words.ingest(state, records, { day, session: day, counted: everyWord }, CFG, predict);
    model.ingest(records, { session: day, day });
  }
  return { model, state };
}

test('words typed as the sequence model predicts them, over many seeds, are about never flagged', () => {
  const flagged = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) => flaggedWords(typeDaysWithModel({ seed }).state));
  assert.ok(flagged.length <= 1, JSON.stringify(flagged));
});

test('words typed as the sequence model predicts them, each occurrence slower or faster throughout, are about never flagged', () => {
  const vocabulary = randomWords(FT, 300, 7).filter((w) => w.length >= 4);
  const flagged = [1, 2, 3, 4].flatMap((seed) => flaggedWords(typeDaysWithModel({ seed, vocabulary, count: 600, skew: 2, occurrenceSd: 0.3 }).state));
  assert.ok(flagged.length <= 1, JSON.stringify(flagged));
});

// Functionality: the user's "beautiful" (typed 14 times over 9 days, with
// errors in 10): its errors spread over "bea", "eau" and "ful", so no
// sequence stands out alone, while the word does, against the prediction
// of the sequence model itself (FT.model).
test('a word with errors spread over its letters is flagged, while none of its sequences is', () => {
  const { model, state } = typeDaysWithModel({ seed: 11, hardP: 0.06 });
  assert.deepEqual(flaggedWords(state), ['beautiful']);
  const sequences = model.evaluate({ day: 10 }), inWord = (k) => ' beautiful '.includes(k);
  assert.deepEqual(plain(Object.values(sequences.all).filter((c) => inWord(c.key) && (c.weak || c.hesitant)).map((c) => c.key)), []);
});

// As a sequence's (FT.evidence), a word's typing weighs less the more
// occurrences came after it and the older it is.
test('a word’s older typing weighs less in its judgement, by the occurrences after it and by its age', () => {
  const state = FT.words.emptyState();
  ingestDay(state, Array(200).fill('water'), 1);
  near(FT.words.evaluate(state, CFG, 1).get('water').n, 200);
  assert.ok(FT.words.evaluate(state, CFG, 200).get('water').n < 150);
  ingestDay(state, Array(200).fill('water'), 2);
  const n = FT.words.evaluate(state, CFG, 2).get('water').n;
  assert.ok(n > 200 && n < 250, String(n));
});

// Functionality: a flagged word is trained in stages, as a sequence is
// (FT.stages): weak -> improving -> consolidating -> mastered, moved by its
// recent typing (its latest days holding 20 occurrences or more on 2 days
// or more) with the sequences' hysteresis. Words never wait their turn:
// the waiting list of the effect measure takes sequences and slip pairs only.
// Days of "beautiful": on day i, typed counts[i - 1] times, every one with
// an error when wrong(day), else clean; one session a day.
function beautifulDays(counts, wrong, state = FT.words.emptyState()) {
  const changes = [];
  counts.forEach((n, i) => {
    const day = i + 1;
    beautifulAmongOthers(state, day, n, (w, pos) => ({ err: wrong(day) && pos === 2 ? 1 : 0 }), flatPrediction(0.005));
    changes.push(...plain(FT.words.endSession(state, FT.words.evaluate(state, CFG, day), { session: day, day }, CFG)));
  });
  return { state, changes, stage: state.words.beautiful.stage };
}
const errorsUntilDay = (last) => (day) => day <= last;

test('a word confirmed on 2 days enters training at once, never waiting its turn', () => {
  const { changes } = beautifulDays([6, 6], () => true);
  assert.deepEqual(changes, [{ key: 'beautiful', from: null, to: 'weak', reason: 'weak', reasons: ['errors'] }]);
});

test('a word’s judgement carries its training stage, as of the evaluation', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const evaluation = FT.words.evaluate(state, CFG, 3);
  assert.deepEqual(plain(evaluation.get('beautiful').stage), { name: 'weak' });
  assert.equal(evaluation.get('water').stage, null);
});

test('a weak word whose last 2 days are clean starts improving, though all its typing still flags it', () => {
  const { state, stage } = beautifulDays([6, 6, 6, 6, 12, 12], errorsUntilDay(4));
  assert.equal(FT.words.evaluate(state, CFG, 6).get('beautiful').weak, true);
  assert.equal(stage.name, 'improving');
});

test('a clean streak on a single day does not graduate a weak word', () => {
  assert.equal(beautifulDays([6, 6, 6, 6, 30], errorsUntilDay(4)).stage.name, 'weak');
});

// Design choice: a word's check passes when the word is typed 2 times or
// more in a session (a sequence's needs 10 keystrokes in 3 distinct words).
test('an improving word starts consolidating in a session that types it twice without a deficit', () => {
  const twice = beautifulDays([6, 6, 6, 6, 12, 12, 2], errorsUntilDay(4)).state.words.beautiful.stage;
  assert.deepEqual(plain(twice), { name: 'consolidating', interval: 1, due: 8 });
  assert.equal(beautifulDays([6, 6, 6, 6, 12, 12, 1], errorsUntilDay(4)).stage.name, 'improving');
});

// Functionality: the words in training, as targets: errors before
// slowness, then by priority (the stage's demand x (1 + the excess)); an
// exercise takes 3 of them (design choice).
const target = (key, o = {}) => ({ key, kind: 'word', priority: 1, errors: true, due: false, ...o });

test('the words in training are targets, those with more errors first, each by its stage’s demand and excess', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const [t] = plain(FT.words.trainingTargets(state, FT.words.evaluate(state, CFG, 2), 2));
  assert.equal(t.key, 'beautiful');
  assert.equal(t.kind, 'word');
  assert.equal(t.stage, 'weak');
  assert.equal(t.errors, true);
  assert.ok(t.priority > 1 && t.excess > 0);
});

const chosenKeys = (targets) => plain(FT.words.forExercise(targets).map((t) => t.key));
const slower = (key, o = {}) => target(key, { errors: false, ...o });

test('an exercise trains at most 3 words', () => {
  const targets = ['water', 'house', 'beautiful', 'people'].map((k) => target(k));
  assert.deepEqual(chosenKeys(targets), ['water', 'house', 'beautiful']);
});

// Design choice: as the sequences (FT.stages.forExercise), about 7 of 10
// places go to words with more errors and the rest to words only slower,
// each kind filling the places the other cannot; a due check keeps one
// place of its own.
test('words with more errors take 2 of the 3 places and words only slower 1, each kind filling the places the other cannot', () => {
  const errors = ['water', 'house', 'people', 'little'].map((k) => target(k));
  const slow = ['think', 'great', 'where', 'should'].map((k) => slower(k));
  assert.deepEqual(chosenKeys([...errors, slow[0]]), ['water', 'house', 'think']);
  assert.deepEqual(chosenKeys(errors), ['water', 'house', 'people']);
  assert.deepEqual(chosenKeys([errors[0], ...slow]), ['water', 'think', 'great']);
});

test('a due check keeps one of the 3 places, however many words wait in training', () => {
  const state = typeDays({ vocabulary: NOISE_WORDS, count: 100, days: 3 });
  const [due, ...weak] = NOISE_WORDS.slice(0, 4);
  weak.forEach((k) => { state.words[k].stage = { name: 'weak' }; });
  state.words[due].stage = { name: 'consolidating', interval: 1, due: 3 };
  const chosen = FT.words.forExercise(FT.words.trainingTargets(state, FT.words.evaluate(state, CFG, 3), 3));
  assert.equal(chosen.length, 3);
  assert.ok(chosen.some((t) => t.key === due && t.due), JSON.stringify(plain(chosen)));
});

test('due checks fill the places the words in training leave', () => {
  const checks = ['water', 'house', 'people'].map((k) => target(k, { due: true, stage: 'consolidating' }));
  assert.deepEqual(chosenKeys([target('beautiful'), ...checks]), ['beautiful', 'water', 'house']);
});

// Functionality (user decision): a word in training is held back while a
// sequence inside it waits its turn on the effect measure's waiting list
// (FT.effect), since practising the word would practise the sequence; it
// is still judged, and trains once the sequence's wait is over.
test('a word holding a sequence on the waiting list is held back: no target, none chosen', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const evaluation = FT.words.evaluate(state, CFG, 2), waiting = [{ key: 'bea', until: 10 }, { key: 'xyz', until: 12 }];
  assert.deepEqual(plain(FT.words.trainingTargets(state, evaluation, 2, waiting)), []);
  assert.deepEqual(plain(FT.words.heldBack(state, evaluation, 2, waiting)), [{ key: 'beautiful', stage: 'weak', waitsFor: [{ key: 'bea', until: 10 }] }]);
  assert.equal(FT.words.trainingTargets(state, evaluation, 2, [{ key: ' be', until: 10 }]).length, 0, 'with the space before it');
});

test('the words held back come in the order they would train in', () => {
  const state = typeDays({ vocabulary: NOISE_WORDS, count: 100, days: 3 });
  const [improving, weak] = NOISE_WORDS;
  state.words[improving].stage = { name: 'improving' };
  state.words[weak].stage = { name: 'weak' };
  const evaluation = FT.words.evaluate(state, CFG, 3), waiting = [improving, weak].map((k) => ({ key: k.slice(0, 2), until: 10 }));
  assert.deepEqual(plain(FT.words.heldBack(state, evaluation, 3, waiting).map((w) => w.key)), [weak, improving]);
});

// User decision: only a sequence of 2 characters or more holds a word back,
// spaces counted; a single letter comes up in all typing.
test('a waiting sequence of 2 characters or more holds a word back, with the space before or after it; a single letter does not', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const evaluation = FT.words.evaluate(state, CFG, 2), targets = (key) => FT.words.trainingTargets(state, evaluation, 2, [{ key, until: 10 }]).length;
  assert.equal(targets('l '), 0);
  assert.equal(targets(' b'), 0);
  assert.equal(targets('t'), 1);
  assert.deepEqual(plain(FT.words.heldBack(state, evaluation, 2, [{ key: 't', until: 10 }])), []);
});

test('a word trains when no sequence inside it waits, or once their wait is over', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const evaluation = FT.words.evaluate(state, CFG, 2);
  assert.deepEqual(plain(FT.words.trainingTargets(state, evaluation, 2, [{ key: 'xyz', until: 10 }]).map((t) => t.key)), ['beautiful']);
  assert.deepEqual(plain(FT.words.trainingTargets(state, evaluation, 2, []).map((t) => t.key)), ['beautiful']);
  assert.deepEqual(plain(FT.words.heldBack(state, evaluation, 2, [])), []);
});

// Functionality: why a word is judged as it is (the Sequences page's
// panel): its typing as typed (not weighted), what its letters predict of
// it, the probabilities, and the days it did worse.
test('a word’s explanation gives its typing, what its letters predict and why it is, or is not yet, confirmed', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const why = plain(FT.words.explain(state, CFG, FT.words.evaluate(state, CFG, 2), 'beautiful'));
  assert.equal(why.kind, 'word');
  assert.equal(why.state, 'weak');
  assert.deepEqual(why.stage, { name: 'weak' });
  assert.equal(why.typed.n, 12);
  assert.equal(why.typed.errors, 12);
  assert.ok(why.typed.expected > 0 && why.typed.expected < 1, String(why.typed.expected));
  assert.deepEqual(why.flagged, { errors: true, time: false });
  assert.equal(why.errorDays, 2);
  assert.equal(why.minDayN, 2);
  assert.ok(why.pWorse > 0.95 && why.latency.relative > 0);
});

test('a word never typed, or a name every object has, has no explanation', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const evaluation = FT.words.evaluate(state, CFG, 2);
  assert.equal(FT.words.explain(state, CFG, evaluation, 'nothing'), null);
  assert.equal(FT.words.explain(state, CFG, evaluation, 'constructor'), null);
});

test('the focus list reads each word’s typing as typed, not weighted for recency', () => {
  const { state } = beautifulDays([6, 6], () => true);
  const c = plain(FT.words.evaluate(state, CFG, 2).get('beautiful'));
  assert.equal(c.typed.n, 12);
  assert.equal(c.typed.errors, 12);
});
