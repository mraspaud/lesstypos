// The daily training explains itself: today's focus on Train and on the
// training summary.
import assert from 'node:assert/strict';
import { step, freshPage, closePage, nav, seedExercises, withProgramme, startTraining, typeUntilEffort, leaveTrainingSummary } from './harness.mjs';

const home = async (page) => { await nav(page, 'home'); await page.locator('#primary').waitFor(); };
const steps = (...types) => types.map((type) => ({ type, minutes: 0.1, enabled: true }));
// Today's focus as the page derives it, in words.
const focusText = (page) => page.evaluate(() => {
  const el = document.createElement('div');
  el.innerHTML = window.FT.fmt.focusPhrase(window.FT.ui.todaysFocus());
  return el.textContent;
});
// Exercises whose sequences th, in, re, an, er and on cost errors, so they are in training.
const seedWeakSequences = (page) => seedExercises(page, { count: 4, words: 120, slips: 0.03, slipsAfter: ['th', 'in', 're', 'an', 'er', 'on'] });

export default async function programme() {
  const page = await freshPage();

  await step('with nothing in training, Train shows no focus line', async () => {
    await home(page);
    assert.equal(await page.locator('#focusline').count(), 0);
  });

  await seedWeakSequences(page);
  await page.waitForFunction(() => window.FT.ui.app.trainer.targets().length > 0);

  await step('Train shows today’s focus as one quiet line under the primary button', async () => {
    await home(page);
    const phrase = await focusText(page);
    assert.ok(phrase, 'something is in training');
    assert.equal(await page.locator('.home-start #focusline').textContent(), 'Today’s focus: ' + phrase);
    assert.ok(await page.locator('#primary ~ #focusline, .row:has(#primary) ~ #focusline').count(), 'under the primary button');
  });

  await step('the training summary says once what today’s focus was', async () => {
    const phrase = await focusText(page);
    await withProgramme(page, steps('relaxed'), async () => {
      await startTraining(page);
      await typeUntilEffort(page);
      await page.keyboard.press('2');
      await page.locator('#progbar').waitFor();
      await page.keyboard.press('Enter');
      await page.getByText('Daily training finished').waitFor();
      assert.deepEqual(await page.getByText(/Today’s focus was/).allTextContents(), ['Today’s focus was ' + phrase + '.']);
      await leaveTrainingSummary(page);
    });
  });

  await closePage(page);
}
