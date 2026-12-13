// Speed bursts (rounds and rests) and the benchmark (three timed trials).
import assert from 'node:assert/strict';
import { step, freshPage, closePage, shots, nav, startExercise, typeWords, typeNextWord, effortQuestion, effortReady, testTimings,
  realTimings, discard, openMore, current, keysSettled, typeOnFor, TYPING_STOPPED_MS, reload, saveSettings, visibleControls, history,
  timeIsUp, beginNextWord, lastSession, lastEntry, rateEffort, untypedWords, typedCount } from './harness.mjs';

const resting = (page) => page.locator('#timer').evaluate((el) => /Rest/.test(el.textContent));
const typedOk = (page) => page.evaluate(() => document.querySelectorAll('.w .ok').length);
// Types a benchmark trial until done (a text or a pattern) is on view.
async function typeTrialUntil(page, done) {
  const shown = page.getByText(done);
  await page.locator('.w').first().waitFor();
  const t0 = Date.now();
  while (!(await shown.isVisible()) && Date.now() - t0 < 30000) {
    if (!(await typeNextWord(page))) await shown.waitFor();
  }
}

// A burst exercise of one round of ROUND_MS with twelve words typed into it.
const ROUND_MS = 3000;
async function typeOneRound(page) {
  await testTimings(page, { burstRoundMs: ROUND_MS, burstRestMs: 1000 });
  await startExercise(page, 'bursts', { minutes: 0.1 });
  await typeWords(page, 12);
}
// The same, then the first letters of the next word until the round's time
// is up; returns that word.
async function typeOneRoundIntoAWord(page) {
  await typeOneRound(page);
  const word = await beginNextWord(page);
  await timeIsUp(page);
  return word;
}
// A burst exercise of two such rounds, twelve words typed into the first.
async function typeFirstOfTwoRounds(page) {
  await testTimings(page, { burstRoundMs: ROUND_MS, burstRestMs: 1000 });
  await startExercise(page, 'bursts', { minutes: 0.2 });
  await typeWords(page, 12);
}
const roundTwoReady = (page) => page.getByText('Round 2 of 2: start typing when ready.').waitFor({ timeout: 8000 });
const hintText = (page) => page.locator('#hint').textContent();
const FINISH_THE_WORD = 'Time is up: finish the word.';
const roundLength = async (page) => { const r = (await lastSession(page)).rounds[0]; return r.end - r.start; };
const roundWords = async (page) => (await lastEntry(page)).burstRounds[0].words;

export default async function bursts() {
  const page = await freshPage();

  await step('a burst round whose time runs out mid-word ends once the word is typed, and counts it', async () => {
    try {
      const word = await typeOneRoundIntoAWord(page);
      await page.waitForTimeout(500);
      assert.ok(!(await effortQuestion(page).isVisible()), 'the round waits for the word');
      await page.keyboard.type(word.slice(2) + ' ', { delay: 5 });
      await rateEffort(page, 0);
      assert.ok(await roundLength(page) > ROUND_MS);
      assert.equal(await roundWords(page), 13);
    } finally { await realTimings(page); }
  });

  await step('a burst round whose time runs out between words ends at time-up', async () => {
    try {
      await typeOneRound(page);
      await rateEffort(page, 0);
      assert.equal(await roundLength(page), ROUND_MS);
      assert.equal(await roundWords(page), 12);
    } finally { await realTimings(page); }
  });

  await step('a word begun as a burst round’s time runs out is waited for 3 s at most; the round then ends at time-up', async () => {
    try {
      await typeOneRoundIntoAWord(page);
      const t0 = Date.now();
      await rateEffort(page, 0);
      assert.ok(Date.now() - t0 >= 2500, 'ended after ' + (Date.now() - t0) + ' ms');
      assert.equal(await roundLength(page), ROUND_MS);
      assert.equal(await roundWords(page), 12);
    } finally { await realTimings(page); }
  });

  await step('pausing while a burst round waits for its word ends the round at time-up', async () => {
    try {
      await typeOneRoundIntoAWord(page);
      await page.waitForTimeout(1000);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Finish and save/ }).waitFor();
      await page.keyboard.press('Enter');
      await rateEffort(page, 0);
      assert.equal(await roundLength(page), ROUND_MS);
      assert.equal(await roundWords(page), 12);
    } finally { await realTimings(page); }
  });

  await step('a word left unfinished when a burst round ends is closed, so the next round starts on a fresh word', async () => {
    try {
      await typeFirstOfTwoRounds(page);
      await beginNextWord(page);
      await timeIsUp(page);
      assert.equal(await hintText(page), FINISH_THE_WORD);
      await page.locator('#timer', { hasText: /^Rest/ }).waitFor();
      assert.notEqual(await hintText(page), FINISH_THE_WORD, 'the hint goes when the round ends');
      await roundTwoReady(page);
      await typeWords(page, 3);
      await rateEffort(page, 0);
      const { words, rounds } = await lastSession(page);
      assert.equal(words[12].stream.at(-1).auto, true, 'closed by the app');
      assert.ok(words[13].stream[0].t >= rounds[1].start, 'round 2 starts on the next word');
      assert.deepEqual((await lastEntry(page)).burstRounds.map((r) => r.words), [12, 3]);
    } finally { await realTimings(page); }
  });

  await step('backspace is ignored while the next burst round waits for its first key', async () => {
    try {
      await typeFirstOfTwoRounds(page);
      const [w] = await untypedWords(page, 1);
      await page.keyboard.type((w[0] === 'z' ? 'y' : 'z') + w.slice(1) + ' ', { delay: 5 });   // a mistake within reach
      await roundTwoReady(page);
      const typed = await typedCount(page);
      for (let i = 0; i < 2; i++) await page.keyboard.press('Backspace');
      assert.equal(await typedCount(page), typed);
      await discard(page);
    } finally { await realTimings(page); }
  });

  await step('a letter typed after a burst round’s time is up, between words, ends the round at time-up', async () => {
    // The page's clock is stepped by hand: time-up at 3.1 s falls between
    // the timer's checks (every 200 ms), and the letter comes at 3.15 s.
    const roundMs = 3100;
    try {
      await testTimings(page, { burstRoundMs: roundMs, burstRestMs: 1000 });
      await startExercise(page, 'bursts', { minutes: 0.1 });
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10));
      for (const w of await untypedWords(page, 12)) { await page.keyboard.type(w + ' '); await page.clock.runFor(50); }
      await page.clock.runFor(roundMs + 50 - 12 * 50);
      const [w] = await untypedWords(page, 1);
      await page.keyboard.type(w + ' ');
      await page.clock.resume();
      await rateEffort(page, 0);
      assert.equal(await roundLength(page), roundMs);
      assert.equal(await roundWords(page), 12);
    } finally { await page.clock.resume(); await realTimings(page); }
  });

  await step('backspace is ignored during the rest between burst rounds', async () => {
    await testTimings(page, { burstRoundMs: 1500, burstRestMs: 4000 });
    try {
      await startExercise(page, 'bursts', { minutes: 0.2 });
      const t0 = Date.now();
      while (!(await resting(page)) && Date.now() - t0 < 10000) await typeNextWord(page, 5);
      const before = await typedOk(page);
      assert.match(await page.locator('#hint').textContent(), /^Round 1: \d+ WPM · \d+% \(.+\)\. Target now \d+ WPM\.$/);   // the countdown is in the timer only
      assert.match(await page.locator('#timer').textContent(), /^Rest · \d:\d\d$/);
      for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
      assert.equal(await typedOk(page), before);
      await discard(page);
    } finally { await realTimings(page); }
  });

  await step('pausing in a burst round closes that round at the pause', async () => {
    await testTimings(page, { burstRoundMs: 4000, burstRestMs: 3000 });
    try {
      await startExercise(page, 'bursts', { minutes: 0.3 });
      await typeWords(page, 3);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');                        // resume: the rest after round 1
      await page.getByText(/Round 1: /).waitFor({ timeout: 3000 });
      await discard(page);
    } finally { await realTimings(page); }
  });

  await step('pausing in the last burst round keeps the exercise until you choose', async () => {
    await testTimings(page, { burstRoundMs: 60000, burstRestMs: 1000 });
    try {
      await startExercise(page, 'bursts', { minutes: 1.5 });
      await typeWords(page, 12);
      await page.keyboard.press('Escape');
      await page.locator('#stopbar').getByText('Paused.').waitFor();
      assert.ok(await page.locator('#window').isVisible());
      await page.keyboard.press('Enter');                         // save
      await effortQuestion(page).waitFor();
      await effortReady(page);
      await page.keyboard.press('0');
      await page.getByText(/finished/).waitFor();
    } finally { await realTimings(page); }
  });

  await step('keys typed on past a trial’s end, Escape included, do nothing until the typing stops; then Enter starts the next trial', async () => {
    await testTimings(page, { benchmarkMinutes: 0.05 });
    try {
      await nav(page, 'home');
      await openMore(page);
      await page.getByRole('button', { name: /Benchmark/ }).click();
      await page.locator('.w').first().waitFor();
      const t0 = Date.now();
      while (await page.locator('#window').isVisible() && Date.now() - t0 < 15000) await page.keyboard.type('the ', { delay: 10 });
      await page.keyboard.type('qehsd', { delay: 20 });   // all of these are page shortcuts
      await page.getByText(/Trial 1 of 3 done/).waitFor({ timeout: 3000 });
      await typeOnFor(page, 3000, ['p', 'e', 'Escape', 'Enter', 'q', 'h', 's', 'd', 't']);
      assert.equal(await current(page), 'summary');
      assert.ok(await page.getByText('Trial 1 of 3 done').isVisible());
      await page.waitForTimeout(TYPING_STOPPED_MS);
      await page.keyboard.press('Enter');
      await page.locator('#window').waitFor();
      assert.match(await page.locator('.ex-head .name').textContent(), /Benchmark/);
      await discard(page);
    } finally { await realTimings(page); }
  });

  await step('a trial saved from the pause is a deliberate end: Enter at once starts the next trial', async () => {
    await saveSettings(page, { benchmarkRun: null });
    await testTimings(page, { benchmarkMinutes: 0.5 });
    try {
      await nav(page, 'home');
      await openMore(page);
      await page.getByRole('button', { name: /Benchmark/ }).click();
      await page.locator('.w').first().waitFor();
      await typeWords(page, 12);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Finish and save/ }).waitFor();
      await page.keyboard.press('Enter');
      await page.getByText('Trial 1 of 3 done').waitFor();
      await page.keyboard.press('Enter');
      await page.locator('#window').waitFor({ timeout: 1000 });
      await discard(page);
    } finally { await realTimings(page); }
  });

  await step('a set left after trial 1 is resumed from Home, also after a reload, and ends complete under one set id', async () => {
    await saveSettings(page, { benchmarkRun: null });
    await testTimings(page, { benchmarkMinutes: 0.08 });
    try {
      const before = (await history(page)).length;
      await nav(page, 'home');
      await openMore(page);
      await page.getByRole('button', { name: /Benchmark/ }).click();
      await typeTrialUntil(page, 'Trial 1 of 3 done');
      await keysSettled(page);
      await page.keyboard.press('Escape');
      await page.locator('#bench', { hasText: 'Resume benchmark: trial 2 of 3' }).waitFor({ state: 'attached' });
      await reload(page);
      await testTimings(page, { benchmarkMinutes: 0.08 });
      await nav(page, 'home');
      assert.match(await page.locator('#bench').textContent(), /Resume benchmark: trial 2 of 3\s*2 × 1 min left$/);
      assert.ok((await visibleControls(page)).includes('bench'), 'offered beside the training, not under More');
      await page.keyboard.press('b');
      await typeTrialUntil(page, 'Trial 2 of 3 done');
      await keysSettled(page);
      await page.keyboard.press('Enter');
      await typeTrialUntil(page, 'Benchmark result');
      await page.getByText('WPM (median of 3 trials)').waitFor();
      const trials = (await history(page)).slice(before).filter((h) => h.type === 'benchmark');
      assert.equal(trials.length, 3);
      assert.equal(new Set(trials.map((h) => h.benchmarkSet)).size, 1);
      assert.equal(await page.evaluate(() => window.FT.ui.app.settings.benchmarkRun), null);
      await keysSettled(page);
      await page.keyboard.press('Enter');
      assert.doesNotMatch(await page.locator('#bench').textContent(), /Resume/);
    } finally { await realTimings(page); }
  });

  await step('a benchmark set runs three trials and shows the median', async () => {
    await saveSettings(page, { benchmarkRun: null });
    await testTimings(page, { benchmarkMinutes: 0.08 });
    try {
      await nav(page, 'home');
      await openMore(page);
      await page.getByRole('button', { name: /Benchmark/ }).click();
      for (let trial = 1; trial <= 3; trial++) {
        await typeTrialUntil(page, trial < 3 ? /Trial \d of 3 done/ : 'Benchmark result');
        if (trial < 3) { await keysSettled(page); await page.keyboard.press('Enter'); }
      }
      await page.getByText('Benchmark result').waitFor();
      await page.getByText('WPM (median of 3 trials)').waitFor();
      if (shots) await page.screenshot({ path: shots + '/benchmark.png', fullPage: true });
      const n = await page.evaluate(() => { const b = window.FT.ui.app.trainer.history().filter((h) => h.type === 'benchmark'); const last = b[b.length - 1].benchmarkSet; return b.filter((h) => h.benchmarkSet === last).length; });
      assert.equal(n, 3);
      await keysSettled(page);
      await page.keyboard.press('Enter');
      await page.locator('#bench', { hasText: /Benchmark/ }).waitFor({ state: 'attached' });
    } finally { await realTimings(page); }
  });

  await step('a text field clicked into just after a trial ends takes the keys typed in it', async () => {
    await saveSettings(page, { benchmarkRun: null, macros: [] });
    await testTimings(page, { benchmarkMinutes: 0.05 });
    try {
      await nav(page, 'home');
      await openMore(page);
      await page.getByRole('button', { name: /Benchmark/ }).click();
      await typeTrialUntil(page, 'Trial 1 of 3 done');
      await nav(page, 'settings/keyboard');
      await page.locator('#macros').click();
      assert.ok(await page.evaluate(() => { const a = window.FT.ui.app; return window.FT.input.keysInFlight(a.typingEndedAt, a.lastKeyInFlightAt, Date.now()); }), 'still in flight');
      await page.keyboard.type('qu');
      assert.equal(await page.locator('#macros').inputValue(), 'qu');
      await nav(page, 'home');
    } finally { await saveSettings(page, { macros: [] }); await realTimings(page); }
  });

  // Last: it moves the page's clock on a day.
  await step('a set whose trial 2 runs after midnight resumes on that day', async () => {
    await saveSettings(page, { benchmarkRun: null });
    await testTimings(page, { benchmarkMinutes: 0.05 });
    try {
      await nav(page, 'home');
      await openMore(page);
      await page.getByRole('button', { name: /Benchmark/ }).click();
      await typeTrialUntil(page, 'Trial 1 of 3 done');
      await page.clock.fastForward('24:00:00');
      await keysSettled(page);
      await page.keyboard.press('Enter');
      await typeTrialUntil(page, 'Trial 2 of 3 done');
      await keysSettled(page);
      await page.keyboard.press('Escape');
      await page.locator('#bench', { hasText: 'Resume benchmark: trial 3 of 3' }).waitFor({ state: 'attached', timeout: 3000 });
    } finally { await realTimings(page); }
  });

  await closePage(page);
}
