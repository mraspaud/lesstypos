// The daily training explains and suggests: today's focus on Train and on
// the training summary, the weekdays of its steps, and the suggestions
// accepted or dismissed in Settings: Daily training.
import assert from 'node:assert/strict';
import { step, shots, freshPage, closePage, nav, navDrawn, reload, saveSettings, seedExercises, withProgramme, startTraining, typeUntilEffort, leaveTrainingSummary, untilResolved } from './harness.mjs';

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
const pendingRules = (page) => page.evaluate(() => window.FT.ui.pendingSuggestions().map((s) => s.rule));
const savedProgramme = (page) => page.evaluate(() => window.FT.ui.app.store.load().then((d) => d.settings.programme));
// Presses Tab until the control with this id has the focus.
async function tabTo(page, id, most = 40) {
  for (let i = 0; i < most; i++) {
    if ((await page.evaluate(() => document.activeElement.id)) === id) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(id + ' is not reached with Tab');
}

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

  await step('while today’s training waits to be resumed, Train shows the focus it started with', async () => {
    await withProgramme(page, null, async () => {
      await page.evaluate(() => {
        const U = window.FT.ui, focus = { kind: 'errors', items: [{ key: 'zq' }] };
        U.app.settings.programmeRun = window.FT.programme.runner(U.programmeDef(), { day: U.today(), focus }).toJSON();
      });
      await home(page);
      assert.match(await page.locator('#primary').textContent(), /^Resume/);
      assert.equal(await page.locator('#focusline').textContent(), 'Today’s focus: fewer errors in zq');
    });
  });

  await step('Train has one quiet line for the pending suggestion, linking to Settings: Daily training', async () => {
    await home(page);
    assert.deepEqual(await pendingRules(page), ['more-targeted']);
    const line = page.locator('#suggestline a');
    assert.equal(await line.textContent(), '1 suggestion for your daily training');
    await line.focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-stab="settings/training"][aria-current="page"]').waitFor();
  });

  await step('a suggestion the typist’s own edit makes moot goes at once, and comes back with the default', async () => {
    await withProgramme(page, null, async () => {
      await navDrawn(page, 'settings/training');
      await page.locator('#accept-more-targeted').waitFor();
      await page.locator('input[type="number"][data-step="4"]').fill('6');
      await page.locator('input[type="number"][data-step="4"]').press('Tab');
      await page.locator('#accept-more-targeted').waitFor({ state: 'detached' });
      await page.locator('#progreset').click();
      await page.locator('#accept-more-targeted').waitFor();
    });
  });

  await step('accepting a suggestion with the keyboard changes the saved daily training, and it is no longer suggested', async () => {
    await withProgramme(page, null, async () => {
      await navDrawn(page, 'settings/training');
      assert.match(await page.locator('#suggestions').textContent(), /in training, with 3 minutes of targeted practice/);
      if (shots) await page.screenshot({ path: shots + '/suggestions.png', fullPage: true });
      await tabTo(page, 'accept-more-targeted');
      await page.keyboard.press('Enter');
      await page.locator('#accept-more-targeted').waitFor({ state: 'detached' });
      const def = await savedProgramme(page);
      assert.deepEqual(['targeted', 'relaxed'].map((t) => def.steps.find((s) => s.type === t).minutes), [5, 3]);
      assert.deepEqual(await pendingRules(page), []);
      await home(page);
      assert.equal(await page.locator('#suggestline').count(), 0);
    });
  });

  await step('dismissing a suggestion with the keyboard hides it, also after a reload, and changes nothing', async () => {
    await withProgramme(page, null, async () => {
      await saveSettings(page, { handledSuggestions: [] });   // as before the one just accepted
      await navDrawn(page, 'settings/training');
      await tabTo(page, 'dismiss-more-targeted');
      await page.keyboard.press(' ');
      await page.locator('#dismiss-more-targeted').waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.FT.ui.app.settings.programme), null, 'the default programme stays');
      await untilResolved(page, () => window.FT.ui.app.store.load().then((d) => d.settings.handledSuggestions.some((r) => r.rule === 'more-targeted')));
      await reload(page);
      assert.deepEqual(await pendingRules(page), []);
      await home(page);
      assert.equal(await page.locator('#suggestline').count(), 0);
    });
  });

  await step('a step’s weekdays change with the keyboard in Settings, and Train counts today’s steps only', async () => {
    await withProgramme(page, null, async () => {
      await navDrawn(page, 'settings/training');
      const days = page.locator('#days-2');   // speed bursts
      assert.equal(await days.locator('summary').textContent(), 'every day');
      await days.locator('summary').focus();
      await page.keyboard.press('Enter');
      await page.locator('#days-2[open]').waitFor();
      const weekday = await page.evaluate(() => new Date().getDay());
      await tabTo(page, 'day-2-' + weekday);
      await page.keyboard.press(' ');
      await page.locator('#days-2[open] summary', { hasText: /^on / }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'day-2-' + weekday, 'the focus stays on the day');
      assert.equal((await savedProgramme(page)).steps[2].days.length, 6);
      if (shots) await page.screenshot({ path: shots + '/weekdays.png', fullPage: true });
      await home(page);   // trained today: the training waits under More, with today's minutes
      const shown = await page.locator('.home-start').textContent();
      assert.match(shown, /17 min/);
      assert.doesNotMatch(shown, /20 min/);
    });
  });

  await step('the last weekday of a step stays ticked, with a short notice saying why', async () => {
    await withProgramme(page, [{ type: 'relaxed', minutes: 1, enabled: true, days: [3] }], async () => {
      await navDrawn(page, 'settings/training');
      await page.locator('#days-0 > summary').focus();
      await page.keyboard.press('Enter');
      await page.locator('#day-0-3').focus();
      await page.keyboard.press(' ');
      await page.locator('#notice', { hasText: 'A step runs on at least one day; to leave it out, switch it off.' }).waitFor();
      assert.equal(await page.locator('#day-0-3').isChecked(), true);
      assert.equal(await page.locator('#days-0 > summary').textContent(), 'on Wed');
    });
  });

  await step('on a day with no step planned, Train says when the next training is and offers no training', async () => {
    const tomorrow = await page.evaluate(() => (new Date().getDay() + 1) % 7);
    await withProgramme(page, ['warmup', 'relaxed'].map((type) => ({ type, minutes: 1, enabled: true, days: [tomorrow] })), async () => {
      await home(page);
      const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      assert.equal(await page.locator('#restline').textContent(), 'No training planned today; next on ' + names[tomorrow] + '.');
      assert.doesNotMatch(await page.locator('.home-start').textContent(), /No exercises are switched on|Daily training again|Start daily training/);
      assert.equal(await page.locator('#more #again, #more #restart').count(), 0);
    });
  });

  await closePage(page);

  await step('after a demanding training, accepting a lighter day changes today’s run only', async () => {
    const tired = await freshPage();
    try {
      await seedExercises(tired, { count: 2, run: 'yesterday', effort: 4, ago: 36 * 3600e3 });
      await tired.evaluate(() => {   // today's training started and paused
        const U = window.FT.ui;
        U.app.settings.programmeRun = window.FT.programme.runner(U.programmeDef(), { day: U.today() }).toJSON();
      });
      assert.ok(!(await pendingRules(tired)).includes('lighter-day'), 'not while today’s run can be resumed');
      await saveSettings(tired, { programmeRun: null });
      await navDrawn(tired, 'settings/training');
      assert.match(await tired.locator('#suggestions').textContent(), /took effort 4\.0 on average over 2 rated exercises/);
      await tabTo(tired, 'accept-lighter-day');
      await tired.keyboard.press('Enter');
      await tired.locator('#accept-lighter-day').waitFor({ state: 'detached' });
      assert.match(await tired.locator('#progedit').textContent(), /14 minutes today, a lighter day without speed bursts or targeted practice\./);
      assert.equal(await savedProgramme(tired), null, 'the saved daily training stays');
      await home(tired);
      assert.equal(await tired.locator('.home-start .lead').textContent(), '14 min: warm-up 2, relaxed practice 5, prose 7');
      if (shots) await tired.screenshot({ path: shots + '/lighter-home.png' });
    } finally { await closePage(tired); }
  });
}
