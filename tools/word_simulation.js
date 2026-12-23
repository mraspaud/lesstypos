// Simulates the judgement of words you stumble on (FT.words) on synthetic
// typing, fed to the sequence model as the trainer feeds it, and prints the
// figures the README quotes: how often a hard word is found, how many words
// typed as their letters predict are flagged, for several prior strengths
// of the error rates, and the method-of-moments estimate of that strength.
// Run: node tools/word_simulation.js [runs]   (default 24; about a minute)
'use strict';
const { load } = require('../test/helpers/load');
const { gauss, randomWords } = require('../test/helpers/model');

const FT = load();
const CFG = FT.model.DEFAULTS;
const RUNS = Number(process.argv[2]) || 24;
const DAYS = 10;
const HARD = 'beautiful';

// Timing records (FT.timing.extract's shape) of words typed one after the
// other, each followed by a space; keystroke(word, pos) → { err, logRatio }.
function typedRecords(words, keystroke) {
  const records = [];
  let text = '';
  words.forEach((word, wordIndex) => {
    Array.from(word + ' ').forEach((ch, pos) => {
      const k = pos < word.length ? keystroke(word, pos) : { err: 0, logRatio: 0 };
      records.push({ ch, ctx: text.slice(-3), word, wordIndex, pos, t: 1000, err: k.err, clean: !k.err,
        logRatio: k.err ? undefined : k.logRatio, wordInitial: pos === 0 });
      text += ch;
    });
  });
  return records;
}

// DAYS days of `count` words a day drawn from vocabulary (rng()^skew picks
// the first words more often), HARD every 100th; each keystroke slips with
// chance hardP in HARD, 1% elsewhere, and its log time ratio is an offset
// shared by its occurrence (spread occurrenceSd) plus noise of spread 0.25.
// Each day's words are predicted by the model as it stood before the day.
function simulate(seed, { vocabulary, count = 400, skew = 1, hardP = 0.01, occurrenceSd = 0 }) {
  const model = FT.model.create(), state = FT.words.emptyState(), rng = FT.rng(seed);
  let offset = 0;
  const keystroke = (w, pos) => {
    if (pos === 0 && occurrenceSd) offset = occurrenceSd * gauss(rng);
    return { err: rng() < (w === HARD ? hardP : 0.01) ? 1 : 0, logRatio: offset + 0.25 * gauss(rng) };
  };
  for (let day = 1; day <= DAYS; day++) {
    const words = Array.from({ length: count }, (_, i) => (i % 100 === 50 ? HARD : vocabulary[Math.floor(rng() ** skew * vocabulary.length)]));
    const records = typedRecords(words, keystroke);
    const predict = FT.words.predictor(model.evaluate({ day }), { minN: CFG.minN, rawCount: model.rawCount });
    FT.words.ingest(state, records, { day, session: day, counted: () => true }, CFG, predict);
    model.ingest(records, { session: day, day });
  }
  return state;
}

const priorOf = (kappa) => ({ kappa: { fallback: kappa, unbounded: kappa, min: Math.min(10, kappa), max: kappa } });
const UNBOUNDED = { kappa: { fallback: 50, unbounded: Infinity, min: 0, max: Infinity } };
// What the judgement flags: whether `hard` (the word typed harder, if
// any), and how many of the others judged.
function verdicts(state, prior, hard = HARD) {
  const judged = Object.values(FT.words.evaluate(state, CFG, DAYS, prior).all).filter((w) => !w.insufficient);
  const flagged = judged.filter((w) => w.weak || w.hesitant).map((w) => w.key);
  return { found: flagged.includes(hard), falseFlags: flagged.filter((k) => k !== hard).length, others: judged.filter((w) => w.key !== hard).length };
}
const median = (values) => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
const seeds = Array.from({ length: RUNS }, (_, i) => i + 1);

const noiseWords = randomWords(FT, 150, 7).filter((w) => w.length >= 4);
const hardRuns = seeds.map((seed) => simulate(seed, { vocabulary: noiseWords, hardP: 0.06 }));
const occurrences = hardRuns[0].words[HARD].days.reduce((n, t) => n + t.n, 0);
console.log(`${RUNS} runs of ${DAYS} days: ${noiseWords.length} words typed as their letters predict (1% errors a keystroke), ` +
  `and "${HARD}" ${occurrences} times with 6% errors a keystroke.`);
console.log('method-of-moments prior strength, unbounded: median ' + Math.round(median(hardRuns.map((s) => FT.words.evaluate(s, CFG, DAYS, UNBOUNDED).hyper.kappa))));
for (const kappa of [20, 30, 50, 100]) {
  const v = hardRuns.map((s) => verdicts(s, priorOf(kappa)));
  console.log(`prior strength ${kappa}: hard word found in ${v.filter((x) => x.found).length} of ${RUNS} runs; ` +
    `${v.reduce((n, x) => n + x.falseFlags, 0)} of ${v.reduce((n, x) => n + x.others, 0)} other words judged were flagged`);
}

const zipfWords = randomWords(FT, 300, 7).filter((w) => w.length >= 4);
const offsetRuns = seeds.map((seed) => verdicts(simulate(seed, { vocabulary: zipfWords, count: 600, skew: 2, occurrenceSd: 0.3 }), undefined, null));
console.log(`all ${zipfWords.length + 1} words typed as predicted, common words most, each occurrence slower or faster throughout (spread 0.3), prior strength 50: ` +
  `${offsetRuns.reduce((n, x) => n + x.falseFlags, 0)} of ${offsetRuns.reduce((n, x) => n + x.others, 0)} words judged were flagged`);
