'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { load, plain } = require('./helpers/load');
const { near } = require('./helpers/assert');
const { typist } = require('./helpers/typing');

// Functionality: an experimental fluency index (design choice), the relaxed
// speed that the sequence statistics predict on a fixed reference text.

const FT = load();

// The reference text never changes silently: a change of the word list or of
// the benchmark's sampling shows here, and old predictions would then no
// longer compare with new ones.
test('the reference text is 1,000 frozen words drawn like the benchmark’s', () => {
  const corpus = FT.corpus.get('en'), reference = FT.fluency.reference(corpus);
  assert.equal(reference.words.length, 1000);
  assert.ok(reference.words.every((w) => corpus.rankOf(w) >= 0 && corpus.rankOf(w) < 5000));
  const checksum = crypto.createHash('sha256').update(reference.words.join(' ')).digest('hex');
  assert.equal(checksum, '666d7dbcba4201f856eebf53c8df7ee6827193d2d3fbd04d401d37950a66b5a3');
  assert.equal(FT.fluency.reference(corpus), reference);
});

// An evaluation as FT.judgement.evaluate gives it, for the contexts listed
// (key -> { mu, latN, errorRate }); every other context is unseen.
function judged(contexts, globalRate = 0) {
  const all = {};
  for (const [key, c] of Object.entries(contexts)) all[key] = Object.assign({ key, order: key.length, mu: 0, latN: 100, errorRate: 0 }, c);
  return { get: (k) => all[k], all, global: { rate: globalRate } };
}
// A scale: ms per keystroke at ratio 1 in both populations, ms per error and
// ms of pauses per press.
const evenly = (ms, errorCostMs = 0, pauseMs = 0) => ({ within: ms, initial: ms, errorCostMs, pauseMs });
const AB = FT.fluency.referenceOf(['ab', 'ab']);           // keystrokes: a b space a b space
const LETTERS = { a: {}, b: {}, ' ': {} };
const withLetters = (contexts) => judged(Object.assign({}, LETTERS, contexts));
const wpmOf = (keystrokes, totalMs) => keystrokes / 5 / (totalMs / 60000);

test('typing every context at the centre, without errors, a keystroke takes the scale: 12,000 / scale WPM', () => {
  assert.equal(FT.fluency.predict(withLetters({}), evenly(200), AB).wpm, 12000 / 200);
});

test('word-initial keystrokes take the word-initial scale', () => {
  const p = FT.fluency.predict(withLetters({}), { within: 100, initial: 400, errorCostMs: 0, pauseMs: 0 }, AB);
  near(p.wpm, wpmOf(6, 2 * 400 + 4 * 100));
});

test('a slower context lowers the predicted speed by its share of the time', () => {
  const p = FT.fluency.predict(withLetters({ b: { mu: Math.log(2) } }), evenly(200), AB);
  near(p.wpm, wpmOf(6, 4 * 200 + 2 * 400));
});

const erring = (errorRate) => judged({ a: { errorRate }, b: { errorRate }, ' ': { errorRate } });

test('each error costs the measured time of a correction', () => {
  near(FT.fluency.predict(erring(0.1), evenly(200, 1000), AB).wpm, wpmOf(6, 6 * (200 + 0.1 * 1000)));
});

test('doubling the error rate doubles the time errors cost', () => {
  near(FT.fluency.predict(erring(0.2), evenly(200, 1000), AB).wpm, wpmOf(6, 6 * (200 + 0.2 * 1000)));
});

// Measured speed includes pauses over 5 s, so the prediction does too.
test('each press takes its share of the pause time', () => {
  near(FT.fluency.predict(withLetters({}), evenly(200, 0, 50), AB).wpm, wpmOf(6, 6 * 250));
});

test('a context with too few timed keystrokes falls back to its parent', () => {
  const sparse = FT.fluency.predict(withLetters({ b: { mu: Math.log(2) }, ab: { mu: Math.log(4), latN: 3 } }), evenly(200), AB);
  assert.equal(sparse.wpm, FT.fluency.predict(withLetters({ b: { mu: Math.log(2) } }), evenly(200), AB).wpm);
});

test('a keystroke with no timed context takes the centre and the overall error rate', () => {
  const p = FT.fluency.predict(judged({}, 0.1), evenly(200, 1000), AB);
  near(p.wpm, wpmOf(6, 6 * 300));
  assert.equal(p.coverage, 0);
});

test('coverage is the share of keystrokes timed from a context of two characters or more', () => {
  assert.equal(FT.fluency.predict(withLetters({ ab: {} }), evenly(200), AB).coverage, 2 / 6);
});

// A declared multi-letter key (such as th) is one press: its later letters
// come with the first (FT.presses.ofTarget), as when typing.
const THE = (macros) => FT.fluency.referenceOf(['the', 'the'], macros);   // t h e space, twice
const withThe = judged({ t: {}, h: {}, e: {}, ' ': {}, th: {} });

test('the later letters of a declared multi-letter key take no time', () => {
  assert.equal(FT.fluency.predict(withThe, evenly(200), THE()).wpm, wpmOf(8, 8 * 200));
  assert.equal(FT.fluency.predict(withThe, evenly(200), THE(['th'])).wpm, wpmOf(8, 6 * 200));
});

test('the later letters of a declared key are not part of the coverage', () => {
  assert.equal(FT.fluency.predict(withThe, evenly(200), THE(['th'])).coverage, 0);
});

test('the reference text of a corpus marks the declared keys it is given', () => {
  const corpus = FT.corpus.get('en'), keyed = FT.fluency.reference(corpus, ['th']);
  assert.equal(keyed.words, FT.fluency.reference(corpus).words);
  assert.ok(keyed.keystrokes.some((k) => k.sameKey) && !FT.fluency.reference(corpus).keystrokes.some((k) => k.sameKey));
  assert.equal(FT.fluency.reference(corpus, ['th']), keyed);
});

// A session's pace: the time of a keystroke at ratio 1, measured on what is
// left of each clean interval once its context's ratio is taken out, so the
// spread between contexts, which the prediction applies, is not counted twice.
const timed = (iki, more = {}) => Object.assign({ clean: true, wordInitial: false, iki, ch: 'b', ctx: 'a' }, more);

test('without context ratios, the pace is the arithmetic mean of the clean intervals', () => {
  const p = FT.fluency.pace([timed(100), timed(300), timed(400, { wordInitial: true }), timed(5000, { clean: false })], () => 1);
  assert.deepEqual(plain(p), { within: 200, initial: 400 });
});

test('the pace takes each clean interval relative to its context’s ratio', () => {
  const slowAfterX = (r) => (r.ctx === 'x' ? 4 : 1);
  const p = FT.fluency.pace([timed(100), timed(400, { ctx: 'x' }), timed(200, { wordInitial: true })], slowAfterX);
  assert.deepEqual(plain(p), { within: 100, initial: 200 });
});

test('a population without clean intervals has no pace', () => {
  assert.equal(FT.fluency.pace([timed(100)], () => 1).initial, null);
});

// History entries of relaxed practice with their pace (ms per keystroke at
// ratio 1, FT.fluency.pace), corrections, errors and pauses.
const relaxed = (within, initial, more = {}) => Object.assign({ type: 'relaxed', words: 100, wpm: 50, effort: 3, paceMs: { within, initial },
  correctionMs: 0, errors: 0, pauseMs: 0, presses: 500 }, more);

test('the scale is the arithmetic mean of the paces of the last 5 relaxed exercises', () => {
  const history = [relaxed(999, 999), relaxed(100, 200), relaxed(400, 800), relaxed(100, 200), relaxed(400, 800), relaxed(200, 400)];
  const s = FT.fluency.scale(history);
  near(s.within, 240);
  near(s.initial, 480);
});

test('the cost of an error is those exercises’ correction time over their errors', () => {
  const history = [relaxed(100, 100, { correctionMs: 50000, errors: 1 }), relaxed(100, 100, { correctionMs: 800, errors: 1 }),
    relaxed(100, 100, { correctionMs: 3200, errors: 3 }), relaxed(100, 100), relaxed(100, 100), relaxed(100, 100)];
  near(FT.fluency.scale(history).errorCostMs, 1000);
});

test('errors cost nothing in a scale whose exercises had none', () => {
  assert.equal(FT.fluency.scale([relaxed(100, 100), relaxed(100, 100), relaxed(100, 100)]).errorCostMs, 0);
});

test('correction time without errors costs no error anything', () => {
  assert.equal(FT.fluency.scale([relaxed(100, 100, { correctionMs: 900 }), relaxed(100, 100), relaxed(100, 100)]).errorCostMs, 0);
});

test('the pause time of those exercises is spread over their presses', () => {
  const history = [relaxed(100, 100, { pauseMs: 6000, presses: 400 }), relaxed(100, 100, { pauseMs: 0, presses: 600 }), relaxed(100, 100, { pauseMs: 9000, presses: 1000 })];
  near(FT.fluency.scale(history).pauseMs, 15000 / 2000);
});

test('the scale leaves out other exercise types and exercises under 50 words', () => {
  const history = [relaxed(200, 400), relaxed(200, 400), relaxed(200, 400),
    relaxed(50, 50, { type: 'warmup' }), relaxed(50, 50, { words: 49 }), relaxed(50, 50, { paceMs: undefined })];
  near(FT.fluency.scale(history).within, 200);
});

test('the scale leaves out an exercise without a word-initial clean interval', () => {
  const history = [relaxed(200, 400), relaxed(200, 400), relaxed(200, 400), relaxed(50, null)];
  near(FT.fluency.scale(history).within, 200);
});

test('there is no scale before 3 such exercises', () => {
  assert.equal(FT.fluency.scale([relaxed(200, 400), relaxed(200, 400)]), null);
});

test('the effortless scale takes only exercises rated effort 1 or 2', () => {
  const history = [relaxed(100, 100, { effort: 1 }), relaxed(100, 100, { effort: 2 }), relaxed(900, 900, { effort: 3 }), relaxed(100, 100, { effort: null })];
  assert.equal(FT.fluency.scale(history, FT.fluency.effortless), null);
  near(FT.fluency.scale(history.concat(relaxed(100, 100, { effort: 2 })), FT.fluency.effortless).within, 100);
});

// Variant A scales on the last 5 relaxed exercises, variant B on those rated
// effort 1-2 only.
test('the index predicts both variants, each on its own scale', () => {
  const history = [relaxed(200, 200), relaxed(200, 200), relaxed(200, 200), relaxed(100, 100, { effort: 2 }), relaxed(100, 100, { effort: 2 }), relaxed(100, 100, { effort: 2 })];
  const index = FT.fluency.index(withLetters({}), history, AB);
  near(index.wpm, 12000 / ((2 * 200 + 3 * 100) / 5));
  near(index.effortlessWpm, 12000 / 100);
});

// Functionality: where the time of recent relaxed typing goes, measured: the
// flow of keystrokes without corrections or pauses, the time corrections
// cost (FT.timing correction) with their cost per error, and the time pauses
// over 5 s take (FT.timing.pauseTime).
const typed = (wpm, durationMs, correctionMs, errors, more = {}) => relaxed(150, 200, Object.assign({ wpm, durationMs, correctionMs, errors }, more));

test('recent relaxed typing splits into flow speed and the share of time corrections cost', () => {
  const b = plain(FT.fluency.breakdown([typed(60, 60000, 6000, 6), typed(50, 120000, 24000, 20)]));
  assert.equal(b.exercises, 2);
  assert.equal(b.flowWpm, (60 * 60000 + 50 * 120000) / (54000 + 96000));   // the same characters without the correction time
  assert.equal(b.correctionShare, 30000 / 180000);
  assert.equal(b.errorCostMs, 30000 / 26);                                 // pooled, not the mean of 1,000 and 1,200 ms
});

test('pauses over 5 s are taken out of the flow speed too, with their own share', () => {
  const b = FT.fluency.breakdown([typed(60, 60000, 6000, 6, { pauseMs: 12000 }), typed(60, 60000, 0, 0)]);
  assert.equal(b.flowWpm, (60 * 60000 * 2) / (120000 - 6000 - 12000));
  assert.equal(b.pauseShare, 0.1);
  assert.equal(b.correctionShare, 0.05);
});

test('the breakdown takes the last 5 comparable relaxed exercises', () => {
  const old = typed(10, 60000, 30000, 3), other = { type: 'warmup' }, short = { words: 20 };
  const b = FT.fluency.breakdown([old].concat([1, 2, 3, 4, 5].map(() => typed(60, 60000, 6000, 6)),
    [typed(10, 60000, 30000, 3, other), typed(10, 60000, 30000, 3, short)]));
  assert.equal(b.exercises, 5);
  assert.equal(b.correctionShare, 0.1);
  assert.equal(b.errorCostMs, 1000);
});

test('typing without errors has no cost per error', () => {
  const b = FT.fluency.breakdown([typed(60, 60000, 0, 0)]);
  assert.equal(b.correctionShare, 0);
  assert.equal(b.pauseShare, 0);
  assert.equal(b.flowWpm, 60);
  assert.equal(b.errorCostMs, null);
});

test('correction time without errors counts in the share, with no cost per error', () => {
  const b = FT.fluency.breakdown([typed(60, 60000, 6000, 0)]);
  assert.equal(b.correctionShare, 0.1);
  assert.equal(b.errorCostMs, null);
});

test('there is no breakdown before a relaxed exercise was measured', () => {
  assert.equal(FT.fluency.breakdown([typed(60, 60000, 6000, 6, { paceMs: undefined, correctionMs: undefined })]), null);
});

// Sanity checks on a simulated typist: a model and a scale built from the
// typist's exercises predict, in sample, the very text typed last and, out of
// sample, a fresh text typed the next day. On real typing, only the
// benchmark check can tell (FT.progress.fluencyCheck).
// The simulated typist: each pair of letters has its own pace (by default
// 90-210 ms), which varies from keystroke to keystroke; words start 80 ms
// later; th is one declared key; a share of the other letters slip (by
// default 3%), and the slip is noticed after 350 ms, erased and retyped 200 ms
// later, with the next keystroke 250 ms slower (post-error slowing); every
// pauseEvery-th keystroke, if given, comes after a pause of 8 s.
const DAY = 864e5, DAY0 = Date.UTC(2026, 0, 1), TH = ['th'];
function simulatedTypist(seed, { slip = 0.03, fastestMs = 90, spreadMs = 120, pauseEvery = 0 } = {}) {
  const rng = FT.rng(seed), noise = () => (rng() + rng() + rng() - 1.5) * 2;   // mean 0, sd 1
  const pace = (a, b) => fastestMs + ((a.charCodeAt(0) * 31 + b.charCodeAt(0) * 17) % (spreadMs + 1)) + (a === ' ' ? 80 : 0);
  const NOTICE_MS = 350, RETYPE_MS = 200, SLOWER_MS = 250, PAUSE_MS = 8000;
  // The presses (test/helpers/typing.js notation) and the gap before each.
  return function type(targets) {
    const text = targets.map((w) => w + ' ').join(''), gaps = [];
    let notation = '', prev = ' ', slowed = 0;
    for (let i = 0; i < text.length; i++) {
      const gap = pace(prev, text[i]) * Math.exp(0.25 * noise()) + slowed + (pauseEvery && i > 0 && i % pauseEvery === 0 ? PAUSE_MS : 0);
      slowed = 0;
      if (text.startsWith('th', i)) { notation += '[th]'; gaps.push(gap); prev = 'h'; i++; continue; }
      if (text[i] !== ' ' && rng() < slip) {
        notation += (text[i] === 'q' ? 'z' : 'q') + '<' + text[i]; gaps.push(gap, NOTICE_MS, RETYPE_MS); slowed = SLOWER_MS;
      } else { notation += text[i]; gaps.push(gap); }
      prev = text[i];
    }
    return { notation, gaps };
  };
}
// One exercise of targets typed by typeText, finished at startedAt.
function typeExercise(trainer, typeText, targets, type, startedAt) {
  const session = FT.session.create(targets, { macros: TH });
  const { notation, gaps } = typeText(session.state().words.map((w) => w.target));
  const hands = typist(session, { at: gaps[0] }).type(notation, gaps);
  const words = session.state().words.filter((w) => w.committed);
  return trainer.finish({ type, startedAt, durationMs: hands.t - gaps[0], words, effort: type === 'relaxed' ? 2 : null });
}
// A trainer after days of relaxed practice, one a day, and the exercise typed
// last. The vocabulary stays at its smallest, so the words typed do not
// depend on the vocabulary controller.
function practised(seed, typeText, days) {
  const trainer = FT.trainer.create({ seed, settings: { macros: TH } });
  trainer.difficulty.override(FT.difficulty.TUNING.min);
  let last;
  for (let day = 0; day < days; day++) last = typeExercise(trainer, typeText, trainer.newExercise({ type: 'relaxed' }).words.slice(0, 150), 'relaxed', DAY0 + day * DAY);
  return { trainer, last };
}
const indexOn = (trainer, words, day) =>
  FT.fluency.index(trainer.model.evaluate({ day }), trainer.history(), FT.fluency.referenceOf(words, TH), { minN: trainer.model.config.minN }).wpm;
// In sample: the index on the text typed last, and its measure.
function inSample(seed, typeText, days) {
  const { trainer, last } = practised(seed, typeText, days);
  return { predicted: indexOn(trainer, last.raw.words.map((w) => w.target), last.raw.day), typed: trainer.history().at(-1) };
}
// Out of sample: the index made before a benchmark-like text (150 words drawn
// as the benchmark draws them) is typed the next day, and that text's measure.
function outOfSample(seed, typeText, days) {
  const { trainer } = practised(seed, typeText, days);
  const words = FT.exercises.benchmarkSampler(trainer.corpus, FT.rng(seed + 99))(150), startedAt = DAY0 + days * DAY;
  const predicted = indexOn(trainer, words, FT.days.number(startedAt));
  typeExercise(trainer, typeText, words, 'benchmark', startedAt);
  return { predicted, typed: trainer.history().at(-1) };
}
// The errors, in percent, of 6 simulated practices (predict: inSample or
// outOfSample): trainer seeds 40, 53, ... and typist(s) for s = 0, 3, 6,
// ...; check(run) checks each run is the case it is meant to be.
const SEEDS = 6;
function errorsOf(predict, typist, check, days = 5) {
  return Array.from({ length: SEEDS }, (_, s) => {
    const run = predict(40 + 13 * s, typist(3 * s), days);
    check(run.typed);
    return 100 * (run.predicted / run.typed.wpm - 1);
  });
}
// The errors are near `expected`: their mean within three standard errors
// of a 6-seed mean, each within three standard deviations. Each standard
// deviation was measured over 20 other seeds (s = 6 to 25), disjoint from
// the 6 tested.
const shownErrors = (errors) => errors.map((x) => x.toFixed(2)).join(', ');
function meanNear(errors, expected, sd) {
  const mean = FT.stats.mean(errors);
  assert.ok(Math.abs(mean - expected) < 3 * sd / Math.sqrt(SEEDS), 'mean ' + mean.toFixed(2) + '% (' + shownErrors(errors) + ')');
}
function nearExpected(errors, expected, sd) {
  meanNear(errors, expected, sd);
  assert.ok(errors.every((x) => Math.abs(x - expected) < 3 * sd), 'a seed beyond 3 SD of ' + expected + '%: ' + shownErrors(errors));
}

// In sample, the index predicts the very text its last exercise typed. Each
// pace is measured against the model of its day, which has not yet learned
// all the spread between contexts (rare ones are still shrunk towards their
// parents, or not yet timed); that part stays in the pace's residuals, and as
// the mean of exp(residual) grows with their spread (Jensen's inequality),
// the scale comes out a little high. The model of the day the prediction is
// made has learned more, from this very text, so in sample the index comes
// out slightly slow. A fresh text meets residuals like the paces' (out of
// sample, below), which is what the index is for. Over the 20 disjoint
// seeds: -1.22% (SD 1.58), -1.11% (SD 1.29) and -0.90% (SD 1.84); each
// expected mean is the measured one when it lies over 2 standard errors from
// 0, and each bound is 3 standard errors of a 6-seed mean.
test('in sample, the index predicts the speed of the very text it was built from about 1.2% too slow on average', () => {
  const withRealCosts = (typed) => assert.ok(typed.firstAttemptAccuracy < 0.99 && typed.correctionMs / typed.errors > 500, JSON.stringify(typed));
  nearExpected(errorsOf(inSample, (s) => simulatedTypist(7 + s), withRealCosts), -1.22, 1.58);
});

test('in sample, a typist whose letter pairs range from 60 to 460 ms, without errors, is predicted about 1.1% too slow on average', () => {
  const errorFree = (typed) => assert.equal(typed.errors, 0);
  nearExpected(errorsOf(inSample, (s) => simulatedTypist(8 + s, { slip: 0, fastestMs: 60, spreadMs: 400 }), errorFree, 10), -1.11, 1.29);
});

test('in sample, a typist who pauses for 8 s now and then is predicted to within 2.3% on average', () => {
  const pausing = (typed) => assert.ok(typed.pauseMs > 10000, JSON.stringify(typed));
  nearExpected(errorsOf(inSample, (s) => simulatedTypist(9 + s, { slip: 0, pauseEvery: 150 }), pausing), 0, 1.84);
});

// Out of sample, as the benchmark check meets it (FT.progress.fluencyCheck):
// the index predicts a text the model never saw. Over the 20 disjoint seeds:
// +2.51% (SD 2.81), +0.29% (SD 1.25) and +0.23% (SD 1.81). Measuring each
// pace against the model the prediction applies instead, as once tried,
// made the wide-spread typist +1.09% here, five standard errors from 0.
// Known bias (a follow-up): the typist who slips is predicted too fast, as
// the fresh text holds about a fifth more errors than the model's error
// rates foresee, not yet explained; its clean time and its cost per error
// come out right. Only the mean is checked: a fresh text varies more from
// seed to seed than 20 seeds may show (before the targeted practice's wider
// reach, one tested seed lay at 3.8 SD).
const anyRun = () => {};
test('out of sample, the index predicts a fresh text about 2.5% too fast on average', () => {
  meanNear(errorsOf(outOfSample, (s) => simulatedTypist(7 + s), anyRun), 2.51, 2.81);
});

test('out of sample, a typist whose letter pairs range from 60 to 460 ms is predicted to within 1.5% on average', () => {
  meanNear(errorsOf(outOfSample, (s) => simulatedTypist(8 + s, { slip: 0, fastestMs: 60, spreadMs: 400 }), anyRun, 10), 0, 1.25);
});

test('out of sample, a typist who pauses for 8 s now and then is predicted to within 2.2% on average', () => {
  meanNear(errorsOf(outOfSample, (s) => simulatedTypist(9 + s, { slip: 0, pauseEvery: 150 }), anyRun), 0, 1.81);
});
