// Insights: the focus list and a sequence's evidence, errors and the
// keyboard heatmap, progress charts and the exercise log; by keyboard and mouse.
import assert from 'node:assert/strict';
import { step, freshPage, closePage, shots, nav, reload, saveSettings, seedExercises, seedWeakSequences, seedHardWord, practise, discard, THORNIUM, isOpen, activeId, PHONE, DESKTOP } from './harness.mjs';

const SEEDED = 7;
// The rows of a list that are not folded away, and where the focus is among them.
const visibleRows = () => [...document.querySelectorAll('[data-row]')].filter((b) => !b.closest('details:not([open])'));
const focusedRow = (page) => page.evaluate((v) => eval(v)().indexOf(document.activeElement), visibleRows.toString());
const chartTitled = (page, title) => page.locator('.progress-chart', { has: page.locator('h3', { hasText: title }) });
const headings = (page, table) => page.locator(table + ' thead th').allTextContents();
const openMoreMeasures = async (page) => { if (!(await isOpen(page, 'moremeasures'))) await page.locator('#moremeasures > summary').click(); };
const openAllSequences = async (page) => {
  if (!(await page.locator('#allseq[open]').count())) await page.locator('#allseq > summary').click();
  await page.getByRole('button', { name: 'All with enough evidence' }).click();
};

export default async function insights() {
  const page = await freshPage();
  await saveSettings(page, { layoutText: THORNIUM });
  await seedWeakSequences(page, { count: SEEDED - 3, words: 200 });   // enough for 3 sequences in training
  await seedExercises(page, { count: 3, type: 'benchmark', set: 'set-1', seed: 2 });

  await step('the exercise log lists every saved exercise, also after a reload', async () => {
    await reload(page);
    await page.keyboard.press('h');
    await page.locator('#alltable tbody tr').first().waitFor();
    assert.equal(await page.locator('#alltable tbody tr').count(), SEEDED);
  });

  await step('the log shows the 8 latest exercises in 6 columns; a shows them all, in every column, and back', async () => {
    await seedExercises(page, { count: 3, words: 60, seed: 5 });   // more than the log shows at first
    await nav(page, 'insights/progress');
    await page.getByRole('heading', { name: 'Recent exercises' }).waitFor();
    assert.equal(await page.locator('#alltable tbody tr').count(), 8);
    assert.deepEqual(await headings(page, '#alltable'), ['When', 'Exercise', 'Min', 'WPM', 'Accuracy', 'Effort']);
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'All exercises' }).waitFor();
    assert.equal(await page.locator('#alltable tbody tr').count(), SEEDED + 3);
    assert.deepEqual(await headings(page, '#alltable'), ['When', 'Exercise', 'Min', 'WPM', 'Accuracy', 'Effort', 'Random words', 'Hesitation', 'Rhythm', 'Vocabulary']);
    await page.keyboard.press('a');
    assert.equal(await page.locator('#alltable tbody tr').count(), 8);
    await page.keyboard.press('?');
    assert.match(await page.locator('#keyhelp').textContent(), /aAll exercises and columns/);
    await page.keyboard.press('Escape');
  });

  await step('sequences page explains a sequence', async () => {
    await page.keyboard.press('q');
    await openAllSequences(page);
    await page.locator('tr[data-key]').first().click();
    await page.locator('#why h2').waitFor();
    assert.match(await page.locator('#why').textContent(), /\d+ occurrences (across \d+ sessions|in 1 session), the recent ones counting most\./);
    if (shots) await page.screenshot({ path: shots + '/sequences.png', fullPage: true });
  });

  await step('the focus table lists the sequences in training in the order they are trained', async () => {
    await page.keyboard.press('q');
    if (!(await page.locator('#allseq[open]').count())) await page.locator('#allseq > summary').click();
    await page.getByRole('button', { name: 'Focus list' }).click();
    // trained in another order than their priorities: the reverse of it
    const trained = await page.evaluate(() => {
      const t = window.FT.ui.app.trainer, real = t.targets;
      const reversed = real().slice().reverse();
      t.targets = () => reversed;
      window.FT.ui.redraw();
      t.targets = real;
      return reversed.map((x) => x.key);
    });
    assert.ok(trained.length >= 2, String(trained));
    const rows = await page.locator('#allseq tr[data-key]').evaluateAll((trs) => trs.map((tr) => tr.dataset.key));
    assert.deepEqual(rows.filter((k) => trained.includes(k)), trained);
  });

  await step('rows of Sequences and Errors open with the keyboard, with j/k and with the arrows', async () => {
    for (const [down, up] of [['j', 'k'], ['ArrowDown', 'ArrowUp']]) {
      await page.keyboard.press('q');
      await openAllSequences(page);
      await page.locator('h1').focus();
      // from the opened row if there is one, else from the top
      const start = await page.evaluate((v) => { const rows = eval(v)(); const sel = document.querySelector('.selected [data-row]'); return sel ? rows.indexOf(sel) : -1; }, visibleRows.toString());
      await page.keyboard.press(down);
      await page.keyboard.press(down);
      await page.keyboard.press(up);
      assert.equal(await focusedRow(page), start < 0 ? 0 : start + 1);
      await page.keyboard.press('Enter');
      await page.locator('#why h2').waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
    }
    await page.keyboard.press('p');                            // practise it
    await page.locator('.w').first().waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('e');
    await page.locator('tr[data-i]').first().waitFor();
    await page.keyboard.press('j');
    await page.keyboard.press('Enter');
    await page.locator('#subex h2').waitFor();
  });

  await step('list keys skip folded rows and continue from the opened row', async () => {
    await page.keyboard.press('q');
    if (await page.locator('#allseq[open]').count()) await page.locator('#allseq > summary').click();
    await page.waitForFunction(() => !document.querySelector('#allseq[open]'));
    const visible = await page.evaluate((v) => eval(v)().length, visibleRows.toString());
    assert.ok(visible >= 3, 'rows shown: ' + visible);
    await page.locator('h1').focus();
    for (let i = 0; i < visible + 3; i++) await page.keyboard.press('j');
    assert.equal(await focusedRow(page), visible - 1);
    await page.evaluate((v) => eval(v)()[1].click(), visibleRows.toString());
    await page.locator('#why h2').waitFor();
    await page.keyboard.press('j');
    assert.equal(await focusedRow(page), 2);
  });

  await step('focus stays put after a filter pill or moving a daily-training step', async () => {
    await page.keyboard.press('q');
    if (!(await page.locator('#allseq[open]').count())) await page.locator('#allseq > summary').click();
    await page.locator('[data-tab="kept"]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), 'kept');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), 'all');
    await nav(page, 'settings/training');
    await page.locator('[data-down="0"]').focus();
    await page.keyboard.press('Enter');
    assert.match(await page.evaluate(() => document.activeElement.id || ''), /^(down|up)-1$/);
  });

  await step('Progress leads with relaxed speed, accuracy and the benchmark; each keeps one sentence, its method under About this measure', async () => {
    await nav(page, 'insights/progress');
    assert.deepEqual(await page.locator('.progress-grid.headline .progress-chart h3').allTextContents(), ['Relaxed speed', 'Accuracy', 'Benchmark']);
    const relaxed = chartTitled(page, 'Relaxed speed');
    assert.equal(await relaxed.locator('p.lead').textContent(), 'Median WPM per day of relaxed practice.');
    const about = relaxed.locator('details.about');
    assert.equal(await about.evaluate((d) => d.open), false);
    assert.ok(!(await about.locator('p').isVisible()));
    await about.locator('summary').click();
    assert.match(await about.locator('p').textContent(), /^Fill shows rated effort/);
    await about.locator('summary').click();
  });

  await step('the other measures fold under More measures, which opens with the keyboard', async () => {
    await nav(page, 'insights/progress');
    assert.equal(await isOpen(page, 'moremeasures'), false);
    assert.ok(!(await page.locator('.progress-chart h3', { hasText: 'Common-pair timing' }).isVisible()));
    await page.locator('#moremeasures > summary').focus();
    await page.keyboard.press('Enter');
    for (const title of ['Common-pair timing', 'Effort signals (experimental)']) await page.locator('.progress-chart h3', { hasText: title }).waitFor();
  });

  await step('Conditions keeps its table; its method is under About this comparison', async () => {
    await nav(page, 'insights/progress');
    const about = page.locator('#conditionsabout');
    assert.equal(await about.evaluate((d) => d.open), false);
    assert.match(await about.textContent(), /bootstrap; Efron & Tibshirani 1993/);
  });

  await step('History shows progress charts with tooltips and tables', async () => {
    await nav(page, 'insights/progress');
    await openMoreMeasures(page);
    for (const title of ['Relaxed speed', 'Benchmark', 'Common-pair timing', 'Accuracy', 'Effort signals (experimental)']) {
      await page.locator('.progress-chart h3', { hasText: title }).waitFor();
    }
    const chart = page.locator('.progress-chart').first();
    await chart.locator('svg circle.pt').first().waitFor();
    const box = await chart.locator('svg').boundingBox();
    await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
    await chart.locator('.tip:not([hidden])').waitFor();
    assert.ok((await chart.locator('details table tbody tr').count()) >= 1);
    if (shots) await page.screenshot({ path: shots + '/history.png', fullPage: true });
  });

  await step('Insights: Progress has a Conditions section', async () => {
    await nav(page, 'insights/progress');
    await page.getByRole('heading', { name: 'Conditions' }).waitFor();
  });

  await step('a past exercise opens from the Progress log with keys only, details and all, and Esc returns', async () => {
    await nav(page, 'insights/progress');
    await page.locator('#alltable').waitFor();
    const firstWpm = await page.locator('#alltable tbody tr').first().locator('td').nth(3).textContent();
    await page.keyboard.press('j');
    await page.keyboard.press('Enter');
    await page.locator('h1', { hasText: /·/ }).waitFor();
    assert.equal(await page.locator('.tile b').first().textContent(), firstWpm);
    await page.keyboard.press('d');
    assert.ok(await page.locator('#details').evaluate((d) => d.open));
    await page.keyboard.press('Escape');
    await page.locator('#alltable').waitFor();
  });

  await step('an exercise whose record is gone says so once, on that page only', async () => {
    await page.evaluate(() => { window.FT.ui.app.trainer.history().push({ id: 'gone', type: 'relaxed', startedAt: Date.now(), durationMs: 60000, words: 60, wpm: 40, firstAttemptAccuracy: 0.99, frontier: 200 }); });
    try {
      await nav(page, 'insights/progress');
      await page.locator('[data-past="gone"]').click();
      await page.locator('#notice', { hasText: /no longer stored/ }).waitFor();
      await nav(page, 'settings/typing');
      assert.equal(await page.locator('#notice').isHidden(), true);
    } finally { await page.evaluate(() => { window.FT.ui.app.trainer.history().pop(); }); }
  });

  await step('a click anywhere in a row of the exercise log opens that exercise', async () => {
    await nav(page, 'insights/progress');
    const row = page.locator('#alltable tbody tr').first();
    const wpm = await row.locator('td').nth(3).textContent();
    await row.locator('td').nth(3).click();
    await page.locator('h1', { hasText: /·/ }).waitFor();
    assert.equal(await page.locator('.tile b').first().textContent(), wpm);
    await page.keyboard.press('Escape');
  });

  await step('with a layout, the Errors page shows a keyboard heatmap of errors and of where wrong presses land', async () => {
    await nav(page, 'insights/errors');
    const heatmap = page.locator('.heatmap').first();
    await heatmap.locator('svg rect.key').first().waitFor();
    assert.ok(await heatmap.locator('svg rect.key').count() >= 30);
    await heatmap.locator('text=␣').first().waitFor();
    await heatmap.getByRole('button', { name: /Where wrong presses land/ }).click();
    await heatmap.locator('svg rect.key').first().waitFor();
    if (shots) await page.screenshot({ path: shots + '/heatmap.png', fullPage: true });
  });

  await step('Errors gives slip rates per press with the counts beside them, and folds letters typed early apart, out of the list', async () => {
    await seedExercises(page, { count: 2, words: 120, slips: 0.01, early: 0.1, seed: 9 });
    await nav(page, 'insights/errors');
    const table = page.locator('#slips');
    assert.deepEqual(await headings(page, '#slips'), ['Intended', 'Typed', 'Kind', 'Rate per press', 'Times', 'Recent examples']);
    assert.match(await table.locator('tbody tr td.num').first().getAttribute('title'), /^[\d.]+ of \d+ presses of /);
    assert.match(await table.locator('tbody tr td').nth(4).textContent(), /^[\d.]+ of \d+$/);
    assert.equal(await isOpen(page, 'premature'), false);             // folded away by default
    await page.locator('#premature > summary').click();
    assert.ok(await page.locator('#premature tbody tr').count() >= 1);
    assert.match(await page.locator('#premature').textContent(), /later in the word/);
    // the seeded slips other than the early letters all type z (x for a z)
    assert.deepEqual((await table.locator('tbody tr td:nth-child(2)').allTextContents()).filter((typed) => typed !== 'z' && typed !== 'x'), []);
    if (shots) await page.screenshot({ path: shots + '/errors.png', fullPage: true });
  });

  await step('Errors marks a pair confirmed more often than chance, not a pair seen in one session only, and keeps space slips apart', async () => {
    // o is common enough that its space slips clear the page's minimum in every seeded vocabulary
    await seedExercises(page, { count: 3, words: 160, slips: 0.01, confusions: { e: 'w', o: ' ' }, confusionRate: 0.15, seed: 11 });
    await seedExercises(page, { count: 1, words: 120, slips: 0.01, confusions: { a: 'q' }, confusionRate: 0.3, seed: 12 });
    await nav(page, 'insights/errors');
    const slipRow = (intended, typed) => page.locator('#slips tbody tr').filter({ has: page.locator('td:nth-child(1)', { hasText: new RegExp('^' + intended + '$') }) })
      .filter({ has: page.locator('td:nth-child(2) .seq', { hasText: new RegExp('^' + typed + '$') }) });
    assert.equal(await slipRow('e', 'w').locator('.pill.confirmed').count(), 1);
    assert.match(await slipRow('e', 'w').locator('.pill.confirmed').getAttribute('title'), /more often than chance for these two keys/i);
    assert.equal(await slipRow('a', 'q').count(), 1);                   // shown, as often as e for w
    assert.equal(await slipRow('a', 'q').locator('.pill.confirmed').count(), 0);
    assert.equal(await slipRow('o', '\u2423').count(), 0);
    assert.equal(await isOpen(page, 'apart'), false);
    await page.locator('#apart > summary').click();
    assert.match(await page.locator('#apart tbody tr', { hasText: 'space' }).first().textContent(), /o.*\u2423/);
  });

  await step('Errors lists letters swapped around the one between with the swapped neighbours', async () => {
    await seedExercises(page, { count: 2, targets: Array(6).fill('living olive long').join(' ').split(' '), slips: 0, swapsAround: ['liv'], seed: 13 });
    await nav(page, 'insights/errors');
    const row = page.locator('#swaps tbody tr').filter({ has: page.locator('td:nth-child(1)', { hasText: /^liv$/ }) });
    assert.match(await row.textContent(), /^livvil/);
    assert.match(await page.locator('#swaps').textContent(), /around the letter between/);
  });

  await step('with a layout, the summary of an exercise has a heatmap under Details', async () => {
    await practise(page);
    await page.keyboard.press('d');
    await page.locator('.heatmap svg rect.key').first().waitFor();
  });

  await step('with a layout, Sequences shows performance by movement type', async () => {
    await nav(page, 'insights/focus');
    await page.locator('#moves > summary').click();            // folded away by default
    const table = page.locator('#movement');
    await table.locator('td', { hasText: 'alternation' }).first().waitFor();
    await table.locator('[data-key]').first().click();
    await page.locator('#why h2').waitFor();
  });

  await step('with a layout, sorting by movement puts the sequences without one last', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    const unnamed = () => page.locator('#allseq tr[data-key] td:nth-child(6)').evaluateAll((tds) => tds.filter((td) => td.textContent === '').length);
    assert.ok(await unnamed() > 0, 'single letters have no movement type');
    for (let i = 0; i < 2; i++) {
      await sortBy(page, 'Movement');   // either way, past the 200 shown
      assert.equal(await unnamed(), 0);
    }
  });

  await step('the current section tab looks selected', async () => {
    await page.keyboard.press('q');
    const look = (sel) => page.locator(sel).evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).fontWeight + getComputedStyle(el).borderColor);
    assert.notEqual(await look('[data-stab="insights/focus"]'), await look('[data-stab="insights/errors"]'));
  });


  await closePage(page);
  await fluencyIndex();
  await longLog();
  await effectMeasure();
  await improvingHeadline();
  await sequenceTable();
  await wordsYouStumbleOn();
}

// The contrast ratio of an element's text on its own background (WCAG 2:
// relative luminance of sRGB colours).
function contrastOf(locator) {
  return locator.evaluate((el) => {
    const luminance = (rgb) => {
      const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const css = getComputedStyle(el), [a, b] = [luminance(css.color), luminance(css.backgroundColor)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
}

// Words you stumble on (FT.words): a word worse than its letters predict is
// in the Focus list as a word, its panel opens from there and from the
// find field, and p practises it.
async function wordsYouStumbleOn() {
  const page = await freshPage();
  await seedHardWord(page);
  const focusWord = (word) => page.locator('.focuslist li[data-word="' + word + '"]');

  // Its slips also flagged sequences inside it, drawn to wait their turn
  // (FT.effect), so the word waits too (user decision), still shown.
  await step('a word you stumble on is in the Focus list, marked as a word, and says why it waits while a sequence inside it does', async () => {
    await nav(page, 'insights/focus');
    await focusWord('beautiful').waitFor();
    const line = await focusWord('beautiful').textContent();
    assert.match(line, /\bword\b/);
    assert.match(line, /waits while .+ on the waiting list \(until .+\)/);
  });

  await step('its panel opens from the Focus list, and p practises the word in an exercise built around it all the same', async () => {
    await focusWord('beautiful').click();
    assert.equal(await explained(page), 'beautiful');
    assert.match(await page.locator('#why').textContent(), /its letters/);
    assert.match(await page.locator('#why').textContent(), /waits while .+ on the waiting list.+counted as practised by you/);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => FT.theme.choose(t), theme);
      assert.ok(await contrastOf(page.locator('#practise .seq')) >= 3, 'the word on the Practise button is legible in the ' + theme + ' theme');
    }
    await page.evaluate(() => FT.theme.choose('system'));
    await page.keyboard.press('p');
    await page.locator('.w').first().waitFor();
    assert.match(await page.locator('.ex-head .name').textContent(), /beautiful/);
    const shown = await page.locator('.w').allTextContents();
    assert.ok(shown.filter((w) => w === 'beautiful').length >= 2, shown.join(' '));
    await discard(page);
  });

  await step('the find field finds a word in any case, and Enter opens its panel', async () => {
    await nav(page, 'insights/focus');
    if (!(await page.locator('#allseq[open]').count())) await page.locator('#allseq > summary').click();
    await find(page, 'Beautiful');
    await page.locator('#wordrows tr[data-word="beautiful"]').waitFor();
    assert.equal(await page.locator('#seqcount').textContent(), '');
    await page.locator('#seqfind').press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
    assert.equal(await explained(page), 'beautiful');
    await find(page, '');
    assert.equal(await page.locator('#wordrows tr').count(), 0);
  });
  await closePage(page);

  // Typed over 2 weeks ago: the sequences inside it have waited their turn.
  const later = await freshPage();
  await seedHardWord(later, { ago: (await later.evaluate(() => FT.effect.WAITING_DAYS) + 1) * 864e5 });
  await step('once the sequences inside it have waited their turn, the word trains, and its Focus row says why from its errors', async () => {
    await nav(later, 'insights/focus');
    const row = later.locator('.focuslist li[data-word="beautiful"]');
    await row.waitFor();
    const line = await row.textContent();
    assert.match(line, /\bword\b/);
    assert.match(line, /errors on \d+ of \d+ times typed, about [\d.]+ expected from its letters/);
    assert.doesNotMatch(line, /waits/);
  });
  await closePage(later);
}

// "Am I improving?" at the top of Progress: relaxed practice on 6 days, no
// benchmark yet.
async function improvingHeadline() {
  const page = await freshPage();
  for (let daysAgo = 5; daysAgo >= 0; daysAgo--) await seedExercises(page, { count: 2, words: 60, ago: daysAgo * 86400e3, seed: 20 + daysAgo });
  const section = page.locator('#improving');

  await step('Progress opens with Am I improving?: one sentence, a line per measure, and a nudge to take a first benchmark', async () => {
    await nav(page, 'insights/progress');
    await section.locator('h2', { hasText: 'Am I improving?' }).waitFor();
    assert.equal(await page.evaluate(() => document.querySelector('#improving').compareDocumentPosition(document.querySelector('.progress-grid')) & Node.DOCUMENT_POSITION_FOLLOWING), 4, 'before the charts');
    const expected = await page.evaluate(() => {
      const report = window.FT.progress.improving(window.FT.ui.app.trainer.history(), Date.now());
      return { answer: window.FT.fmt.improvingHeadline(report.headline), lines: report.measures.map(window.FT.fmt.improvingLine) };
    });
    assert.equal(await section.locator('.answer').textContent(), expected.answer);
    assert.deepEqual(await section.locator('li').allTextContents(), expected.lines);
    assert.match(expected.lines[0], /^Common-pair time since .+: \d+ → \d+ ms on 6 days, /);
    assert.match(await section.locator('#benchmarknudge').textContent(), /^No benchmark yet: take one from Train \(3 × 1 min\)/);
    if (shots) await page.screenshot({ path: shots + '/improving.png', fullPage: true });
  });

  await step('its link opens Is training helping? by keyboard and moves the focus there', async () => {
    await nav(page, 'insights/progress');
    assert.equal(await isOpen(page, 'effect'), false);
    const looksLikeALink = await section.getByRole('button', { name: 'Is training helping?' }).evaluate((b) => {
      const a = document.body.appendChild(document.createElement('a'));
      a.href = '#';
      const same = getComputedStyle(b).color === getComputedStyle(a).color && getComputedStyle(b).textDecorationLine.includes('underline');
      a.remove();
      return same;
    });
    assert.ok(looksLikeALink, 'link colour and underline');
    await section.getByRole('button', { name: 'Is training helping?' }).focus();
    await page.keyboard.press('Enter');
    assert.equal(await isOpen(page, 'effect'), true);
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#effect > summary')), true);
    await page.keyboard.press('a');                                   // the page's keys still work
    await page.getByRole('heading', { name: 'All exercises' }).waitFor();
  });

  await step('About this measure names the trend test and Holm’s correction, says days are not independent, and these are trends, not causes', async () => {
    await nav(page, 'insights/progress');
    const about = page.locator('#improvingabout');
    assert.equal(await about.evaluate((d) => d.open), false);
    await about.locator('summary').focus();
    await page.keyboard.press('Enter');
    const text = await about.textContent();
    assert.match(text, /Theil–Sen slope \(Theil 1950; Sen 1968\)/);
    assert.match(text, /Mann–Kendall trend test \(Mann 1945; Kendall 1975\)/);
    assert.match(text, /Holm’s correction \(Holm 1979\)/);
    assert.match(text, /consecutive days are not independent .*so a verdict may be surer than it should be/i);
    assert.match(text, /trends, not causes/);
    assert.match(text, /design choice/);
  });

  await closePage(page);
}

// Is training helping? Folded on Progress: not enough data while the
// periods run, and trained against waiting once enough of them are over
// (a profile with known items, so no drawn word decides what it shows).
async function effectMeasure() {
  const page = await freshPage();
  await seedExercises(page, { count: 4, words: 120, slips: 0.02, slipsAfter: ['th', 'an', 'in'], seed: 13 });

  await step('Is training helping? is folded on Progress, and says there is not enough data yet while every period runs', async () => {
    await nav(page, 'insights/progress');
    assert.equal(await isOpen(page, 'effect'), false);
    assert.match(await page.locator('#effect > summary').textContent(), /^Is training helping\?.*preliminary/);
    await page.locator('#effect > summary').click();
    assert.match(await page.locator('#effect').textContent(), /not enough data yet/i);
    await page.locator('#effectabout > summary').click();
    assert.match(await page.locator('#effectabout').textContent(), /a common design; it can overstate effects when people wait for help \(Cunningham et al\. 2013\)/);
    assert.match(await page.locator('#effectabout').textContent(), /Welch t-interval.*not independent/);
    assert.match(await page.locator('#effectabout').textContent(), /design choice/);
  });

  await step('with 15 items over on each side, it shows the change of each side, the difference in change with its interval, the practice of each side and the waiting items practised by you, for sequences and slip pairs', async () => {
    await page.evaluate(() => {
      const FT = window.FT, app = FT.ui.app, today = FT.days.number(Date.now()), profile = JSON.parse(JSON.stringify(app.trainer.profile()));
      const items = {};
      ['ab', 'cd', 'ef', 'gh', 'ij', 'kl', 'mn', 'op', 'qr', 'st', 'uv', 'wx', 'yz', 'ba', 'dc'].forEach((key, i) => {
        items['sequence:' + key] = { kind: 'sequence', key, reasons: ['errors'], day: today - 20, waits: false, before: [100, 20, 0, 0], after: [100, 9 + (i % 3), 0, 0], practice: 120 };
        items['sequence:' + key + key] = { kind: 'sequence', key: key + key, reasons: ['errors'], day: today - 20, waits: true, before: [100, 20, 0, 0], after: [100, 18 + (i % 3), 0, 0], practice: i < 2 ? 30 : 0, practised: i < 2 };
        const pair = (actual, waits, after, practice) => {
          items[FT.effect.itemKey.pair(key[0], actual)] = { kind: 'pair', expected: key[0], actual, day: today - 20, waits, before: [100, 5], after: [100, after + (i % 3)], practice };
        };
        pair('1', false, 2, 200);
        pair('2', true, 3, 0);
      });
      profile.effect = { recent: {}, items };
      app.trainer = FT.trainer.create({ profile, settings: app.trainerSettings });
    });
    await nav(page, 'insights/progress');
    await page.locator('#effect > summary').click();
    const row = page.locator('#effect tr', { hasText: 'Sequences: errors' });
    const cells = await row.locator('td').allTextContents();
    assert.deepEqual([cells[1], cells[2], cells[3], cells[5]], ['15 / 15 (2 practised by you)', '−10.00 pts', '−1.00 pts', '120 / 4']);
    assert.match(cells[4], /^−9\.00 pts \(−[\d.]+ to −[\d.]+ pts\)$/);
    const pairCells = await page.locator('#effect tr', { hasText: 'Slip pairs' }).locator('td').allTextContents();
    assert.deepEqual([pairCells[1], pairCells[2], pairCells[3], pairCells[5]], ['15 / 15', '−2.00 pts', '−1.00 pts', '200 / 0']);
    assert.match(pairCells[4], /^−1\.00 pts \(−[\d.]+ to −[\d.]+ pts\)$/);
    assert.match(await page.locator('#effect tr', { hasText: 'Sequences: time' }).textContent(), /not enough data yet/);
    assert.match(await page.locator('#effect').textContent(), /60 items: 30 trained, 30 drawn to wait/);
    if (shots) await page.screenshot({ path: shots + '/effect.png', fullPage: true });
  });

  await closePage(page);
}

// The experimental fluency index: its chart (two series, coverage in the
// tooltip, a table), the measured breakdown of recent typing time and the
// benchmark check, once relaxed practice covers enough of the reference text.
async function fluencyIndex() {
  const page = await freshPage();
  await seedExercises(page, { count: 6, words: 120, effort: 2, seed: 3 });
  await seedExercises(page, { count: 3, type: 'benchmark', set: 'set-1', seed: 4 });

  await step('Progress shows the fluency index and checks it against the benchmark', async () => {
    await nav(page, 'insights/progress');
    await openMoreMeasures(page);
    const chart = chartTitled(page, 'Fluency (experimental)');
    await chart.locator('svg circle.pt.second').waitFor();             // one day: points, no lines
    assert.match(await chart.locator('p.lead').textContent(), /^An experimental prediction, not a measurement/);
    await chart.locator('details.about > summary').click();
    const method = await chart.locator('details.about > p').first().textContent();
    assert.match(method, /Kalfaoğlu & Stafford 2014/);
    assert.match(method, /error rates still come from all your practice; only its speed scale and correction cost come from the exercises you rated effort 1–2/);
    assert.match(await chart.locator('#timebreakdown').textContent(),
      /^Flow speed \d+ WPM: your speed if corrections took no extra time, without pauses over 5 s · pauses over 5 s and corrections take \d+% of your typing time \(about [\d.]+ s per error\)/);
    await chart.locator('svg').scrollIntoViewIfNeeded();
    const box = await chart.locator('svg').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    assert.match(await chart.locator('.tip:not([hidden])').textContent(), /WPM predicted.*effortless \d+ WPM, coverage \d+%/s);
    assert.ok((await chart.locator('details.tableview table tbody tr').count()) >= 1);
    const check = chart.locator('#fluencycheck');
    assert.equal(await check.locator('tbody tr').count(), 1);
    assert.ok(await check.locator('.tablewrap').evaluate((w) => w.scrollWidth <= w.clientWidth), 'the benchmark check fits its column');
    assert.match(await check.textContent(), /Predicted speed was off by [\d.]+ WPM on average over 1 benchmark, (over|under)-predicting/);
    if (shots) await page.screenshot({ path: shots + '/fluency.png', fullPage: true });
  });

  await closePage(page);
}

// A log longer than a screen: the whole of it, and the folds opened on
// Progress, stay as they were while the page is drawn again.
async function longLog() {
  const page = await freshPage();
  await seedExercises(page, { count: 21, seed: 6 });
  const rows = (page) => page.locator('#alltable tbody tr').count();

  await step('folds without an id stay open when a shows the whole log: About this measure, Show as table', async () => {
    await nav(page, 'insights/progress');
    const relaxed = chartTitled(page, 'Relaxed speed');
    await relaxed.locator('details.about > summary').click();
    await relaxed.locator('details.tableview > summary').click();
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'All exercises' }).waitFor();
    assert.ok(await relaxed.locator('details.about').evaluate((d) => d.open), 'About this measure');
    assert.ok(await relaxed.locator('details.tableview').evaluate((d) => d.open), 'Show as table');
  });

  await step('the whole log stays after the way back from a past exercise, and Progress entered anew shows the recent ones', async () => {
    await nav(page, 'insights/progress');
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'All exercises' }).waitFor();
    await page.locator('#alltable tbody tr').nth(19).locator('[data-row]').focus();
    await page.keyboard.press('Enter');
    await page.locator('#backlog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('heading', { name: 'All exercises' }).waitFor();
    assert.ok(await rows(page) >= 20);
    await nav(page, 'home');
    await nav(page, 'insights/progress');
    await page.getByRole('heading', { name: 'Recent exercises' }).waitFor();
    assert.equal(await rows(page), 8);
  });

  await closePage(page);
}

// The sequences of the All sequences table, in their order.
const tableKeys = (page) => page.locator('#allseq tr[data-key]').evaluateAll((trs) => trs.map((tr) => tr.dataset.key));
// The sequence with enough evidence typed least often: past the 200 the table shows once there are more.
const rarestJudged = (page) => page.evaluate(() => {
  const t = window.FT.ui.app.trainer, all = t.evaluate().all, ctxs = t.model.state().contexts;
  const typed = (k) => ctxs[k].buckets.reduce((n, b) => n + b.count, 0);
  const judged = Object.keys(all).filter((k) => all[k].state !== 'insufficient' && all[k].state !== 'redundant');
  return { count: judged.length, key: judged.sort((a, b) => typed(b) - typed(a)).pop() };
});
const sortBy = (page, label) => page.locator('#allseq th .sorthead', { hasText: label }).click();
// The heading the table is sorted by, and how: 'Seen descending'.
const sortedColumn = (page) => page.locator('#allseq th[aria-sort]').evaluate((th) => th.querySelector('button').firstChild.textContent.trim() + ' ' + th.getAttribute('aria-sort'));
const seenCounts = (page) => page.locator('#allseq tr[data-key] td:nth-child(3)').evaluateAll((tds) => tds.map((td) => Number(td.textContent)));
const find = (page, text) => page.locator('#seqfind').fill(text);
// How often each sequence was typed: every occurrence kept, old or new.
// The why panel's line on the evidence, as text.
const evidenceLine = (page) => page.locator('#why dt', { hasText: 'Evidence' }).locator('xpath=following-sibling::dd[1]').textContent();
// The evidence a sequence with too few has, as the why panel should give it:
// its recency-weighted count to one decimal, never rounded up to the bar.
const evidenceNeeded = (page, key) => page.evaluate((k) => {
  const t = window.FT.ui.app.trainer;
  return { has: (Math.floor(t.evaluate().all[k].n * 10) / 10).toFixed(1), needed: t.model.config.minN };
}, key);
// The statuses in the order of urgency the Status column sorts by.
const STATUS_LABELS = ['more errors', 'slower', 'in training', 'improving', 'not yet confirmed', 'waiting its turn', 'consolidating', 'mastered',
  'fine', 'same as shorter', 'too few yet'];
// The place of each row's status in that order, down the table.
const statusRanks = async (page) => (await page.locator('#allseq tr[data-key] td:nth-child(2) .pill').allTextContents()).map((label) => STATUS_LABELS.indexOf(label));
const timesTyped = (page, keys) => page.evaluate((ks) => {
  const ctxs = window.FT.ui.app.trainer.model.state().contexts;
  return ks.map((k) => ctxs[k].buckets.reduce((n, b) => n + b.count, 0));
}, keys);
const explained = (page) => page.locator('#why h2 .seq').textContent();
const asShown = (key) => key.replace(/ /g, '␣');
const NONE_FOUND = (typed) => 'No sequence you’ve typed contains ' + typed + '.';
// A row's cell in a column (1-based), as text.
const cellOf = (page, key, column) => page.locator('#allseq tr[data-key="' + key + '"] td:nth-child(' + column + ')').textContent();
// The group tabs pressed: none while a find lists every sequence.
const pressedTabs = (page) => page.locator('#allseq .tabs [aria-pressed="true"]').allTextContents();
// A sequence of each kind, the most seen (none across a space): fine and
// outside training (three letters, so that few contain it), too few yet
// (typed more than once, and once), and the same as shorter.
const sequencesOfEachKind = (page) => page.evaluate(() => {
  const t = window.FT.ui.app.trainer, all = t.evaluate().all, ctxs = t.model.state().contexts;
  const keys = Object.keys(all).filter((k) => !k.includes(' ')).sort((a, b) => all[b].n - all[a].n);
  const typed = (k) => ctxs[k].buckets.reduce((n, b) => n + b.count, 0);
  const few = keys.find((k) => all[k].state === 'insufficient' && typed(k) > 1);
  return {
    fine: keys.find((k) => all[k].state === 'ok' && !ctxs[k].stage && k.length === 3),
    few, fewTimes: typed(few),
    once: keys.find((k) => all[k].state === 'insufficient' && typed(k) === 1),
    redundant: keys.find((k) => all[k].state === 'redundant'),
  };
});

// Finding and sorting in the All sequences table, with more sequences than it shows.
async function sequenceTable() {
  const page = await freshPage();
  await seedExercises(page, { count: 4, words: 150, seed: 9, ago: 120 * 864e5 });   // long ago: weighs less than it counts
  await seedExercises(page, { count: 16, words: 150 });
  await seedWeakSequences(page, { seed: 12 });   // a focus list of several, in the order of training
  await seedExercises(page, { targets: Array(10).fill({ word: 'qzq', source: 'frontier' }), seed: 11 });   // in no word of the list

  await step('Find a sequence keeps the rows that contain it, also one past the 200 shown', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    const rarest = await rarestJudged(page);
    assert.ok(rarest.count > 200, 'judged: ' + rarest.count);
    assert.ok(!(await tableKeys(page)).includes(rarest.key));
    await find(page, rarest.key);
    const found = await tableKeys(page);
    assert.ok(found.includes(rarest.key), found.join('|'));
    assert.ok(found.every((k) => k.includes(rarest.key)), found.join('|'));
  });

  await step('names objects have built in are no sequences: they find nothing and break nothing', async () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty']) {
      await find(page, name);
      assert.deepEqual(await tableKeys(page), [], name);
      assert.equal(await page.locator('#seqcount').textContent(), NONE_FOUND(name));
    }
    await find(page, '');
  });

  await step('a polite line under the field says how many of the group, or of the sequences found, are shown, while some are not', async () => {
    const count = page.locator('#seqcount');
    assert.equal(await count.getAttribute('aria-live'), 'polite');
    const rarest = await rarestJudged(page);
    await find(page, '');
    assert.equal(await count.textContent(), '200 of ' + rarest.count + ' shown');
    const containingE = await page.evaluate(() => Object.keys(window.FT.ui.app.trainer.evaluate().all).filter((k) => k.includes('e')).length);
    await find(page, 'e');
    assert.equal(await count.textContent(), '200 of ' + containingE + ' shown');
    await find(page, rarest.key);
    assert.ok((await tableKeys(page)).length < 200);
    assert.equal(await count.textContent(), '');
    await page.getByRole('button', { name: 'Focus list' }).click();
    await find(page, '');
    assert.ok((await tableKeys(page)).length < 200);
    assert.equal(await count.textContent(), '');
    await page.getByRole('button', { name: 'All with enough evidence' }).click();
  });

  await step('Seen is how often each sequence was typed, old typing in full, in every row, and the table sorts by it', async () => {
    for (const text of ['', 'e']) {   // the group, then sequences found, those with too few among them
      await find(page, text);
      const seen = await seenCounts(page);
      assert.deepEqual(seen, await timesTyped(page, await tableKeys(page)), text);
      assert.deepEqual(seen.slice(text.length), seen.slice(text.length).sort((a, b) => b - a), text);   // after the sequence found in full
    }
    await find(page, '');
  });

  await step('with the Focus list chosen, a fine sequence is found as a row, no group pressed, and Enter opens its evidence', async () => {
    const { fine } = await sequencesOfEachKind(page);
    await page.getByRole('button', { name: 'Focus list' }).click();
    await find(page, fine);
    assert.equal((await tableKeys(page))[0], fine);
    assert.equal(await cellOf(page, fine, 2), 'fine');
    assert.deepEqual(await pressedTabs(page), []);
    await page.locator('#seqfind').press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
    assert.equal(await explained(page), fine);
  });

  await step('a find says one thing at most: how many are shown, while some are not', async () => {
    const { fine } = await sequencesOfEachKind(page);
    await find(page, fine);
    assert.equal(await page.locator('#seqcount').textContent(), '');
    assert.equal(await page.locator('#seqrows p').count(), 0);
    assert.doesNotMatch(await page.locator('#allseq').textContent(), /in this group/);
  });

  await step('clearing the find brings back the group chosen, in its own order', async () => {
    const { fine } = await sequencesOfEachKind(page);
    await find(page, '');
    assert.deepEqual(await pressedTabs(page), ['Focus list']);
    assert.equal(await page.locator('#allseq th[aria-sort]').count(), 0);   // the order of training
    assert.ok(!(await tableKeys(page)).includes(fine));
    await page.getByRole('button', { name: 'All with enough evidence' }).click();
  });

  await step('a sort chosen while finding goes with the find: cleared, the Focus list is back in the order of training', async () => {
    await page.getByRole('button', { name: 'Focus list' }).click();
    const training = await tableKeys(page);
    assert.ok(training.length > 1, training.join('|'));
    await find(page, 'e');
    await sortBy(page, 'Errors');
    assert.equal(await sortedColumn(page), 'Errors descending');
    await find(page, '');
    assert.equal(await page.locator('#allseq th[aria-sort]').count(), 0);
    assert.deepEqual(await tableKeys(page), training);
  });

  await step('with the Focus list chosen, the sequences found come the most seen first', async () => {
    await find(page, 'th');
    assert.equal(await sortedColumn(page), 'Seen descending');
    const seen = await seenCounts(page);
    assert.ok(seen.length > 1);
    assert.deepEqual(seen, seen.slice().sort((a, b) => b - a));
    await find(page, '');
    await page.getByRole('button', { name: 'All with enough evidence' }).click();
  });

  await step('a sequence with too little evidence is found as a row with how often it was typed; its evidence says so plainly, and p practises it', async () => {
    const { few, fewTimes } = await sequencesOfEachKind(page);
    await find(page, few);
    assert.equal((await tableKeys(page))[0], few);
    assert.equal(await cellOf(page, few, 2), 'too few yet');
    assert.equal(await cellOf(page, few, 3), String(fewTimes));
    await page.locator('#allseq tr[data-key="' + few + '"] [data-row]').click();
    assert.equal(await explained(page), few);
    const { has, needed } = await evidenceNeeded(page, few);
    assert.ok(Number(has) < needed, has);
    assert.equal(await evidenceLine(page), has + ' of the ' + needed + ' recency-weighted occurrences needed (typed ' + fewTimes + ' times; older typing counts less).');
    assert.match(await page.locator('#why').textContent(), /too few yet: not enough evidence yet to judge it\./);
    await page.keyboard.press('p');
    await page.locator('.w').first().waitFor();
    await page.keyboard.press('Escape');
  });

  await step('a sequence no word in the list contains says so, with no Practise button and no p', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    const uncarried = await page.evaluate(() => {
      const t = window.FT.ui.app.trainer;
      return Object.keys(t.evaluate().all).find((k) => !k.includes(' ') && !t.corpus.hasCarriers(k));
    });
    assert.ok(uncarried);
    await find(page, uncarried);
    await page.locator('#seqfind').press('Enter');
    assert.equal(await explained(page), uncarried);
    assert.match(await page.locator('#why').textContent(), /No word in the word list contains it/);
    assert.equal(await page.locator('#practise').count(), 0);
    await page.keyboard.press('?');
    assert.doesNotMatch(await page.locator('#keyhelp').textContent(), /Practise/);
    await page.keyboard.press('Escape');
    await find(page, '');
  });

  await step('a sequence judged with its shorter one is found as a row, same as shorter', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    const { redundant } = await sequencesOfEachKind(page);
    await find(page, redundant);
    assert.equal((await tableKeys(page))[0], redundant);
    assert.equal(await cellOf(page, redundant, 2), 'same as shorter');
    await find(page, '');
  });

  await step('choosing a group while finding clears the find and shows the group', async () => {
    await find(page, 'th');
    await page.getByRole('button', { name: 'Consolidating and mastered' }).click();
    assert.equal(await page.locator('#seqfind').inputValue(), '');
    assert.deepEqual(await pressedTabs(page), ['Consolidating and mastered']);
    await page.getByRole('button', { name: 'All with enough evidence' }).click();
  });

  await step('a column heading sorts the rows by it, again in reverse', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    await find(page, '');
    assert.equal(await sortedColumn(page), 'Seen descending');
    const seen = await seenCounts(page);
    assert.deepEqual(seen, seen.slice().sort((a, b) => b - a));
    await sortBy(page, 'Seen');
    assert.equal(await sortedColumn(page), 'Seen ascending');
    const rarest = await seenCounts(page);
    assert.deepEqual(rarest, rarest.slice().sort((a, b) => a - b));
    assert.ok(rarest[0] < seen[seen.length - 1], 'the rarest come first, past the 200 shown before');
    await sortBy(page, 'Sequence');
    assert.equal(await sortedColumn(page), 'Sequence ascending');
    const first = (await tableKeys(page))[0];
    await sortBy(page, 'Sequence');
    assert.equal(await sortedColumn(page), 'Sequence descending');
    assert.ok((await tableKeys(page))[0].localeCompare(first) > 0);
  });

  await step('a sequence typed once says so in the singular', async () => {
    const { once } = await sequencesOfEachKind(page);
    await find(page, once);
    assert.equal(await cellOf(page, once, 3), '1');
    await page.locator('#seqfind').press('Enter');
    assert.match(await evidenceLine(page), /\(typed 1 time; older typing counts less\)\.$/);
    await find(page, '');
  });

  await step('a number column sorts the largest first at its first press; another group starts from its own order', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    await find(page, '');
    await sortBy(page, 'Errors');
    assert.equal(await sortedColumn(page), 'Errors descending');
    await sortBy(page, 'Seen');
    assert.equal(await sortedColumn(page), 'Seen descending');
    await sortBy(page, 'Seen');
    await page.getByRole('button', { name: 'Consolidating and mastered' }).click();
    await page.getByRole('button', { name: 'All with enough evidence' }).click();
    assert.equal(await sortedColumn(page), 'Seen descending');
  });

  await step('Status sorts by meaning, the most urgent first: more errors, slower, in training … fine, too few yet', async () => {
    await sortBy(page, 'Status');
    assert.equal(await sortedColumn(page), 'Status ascending');
    const ranks = await statusRanks(page);
    assert.ok(!ranks.includes(-1) && new Set(ranks).size >= 2, String(ranks));
    assert.deepEqual(ranks, ranks.slice().sort((a, b) => a - b));
  });

  await step('among the sequences found, same as shorter sorts after fine and before too few yet', async () => {
    const text = await page.evaluate(() => {   // found with fine, same as shorter and too few yet, all shown
      const all = window.FT.ui.app.trainer.evaluate().all, keys = Object.keys(all);
      return keys.filter((s) => s.length <= 2 && !s.includes(' ')).find((s) => {
        const states = keys.filter((k) => k !== s && k.includes(s)).map((k) => all[k].state);
        return states.length < 200 && ['ok', 'redundant', 'insufficient'].every((st) => states.includes(st));
      });
    });
    assert.ok(text);
    await find(page, text);
    while (await sortedColumn(page) !== 'Status ascending') await sortBy(page, 'Status');
    const ranks = (await statusRanks(page)).slice(1);   // after the sequence found in full
    assert.ok(ranks.includes(STATUS_LABELS.indexOf('same as shorter')), String(ranks));
    assert.deepEqual(ranks, ranks.slice().sort((a, b) => a - b));
    await find(page, '');
  });

  await step('finding nothing names what was typed, a space as ␣', async () => {
    await find(page, 'qx_');
    assert.equal(await page.locator('#seqcount').textContent(), NONE_FOUND('qx␣'));
    assert.deepEqual(await tableKeys(page), []);
    assert.equal(await page.locator('#seqrows p').count(), 0);
    await find(page, '');
  });

  await step('a sequence found in full is its row, first', async () => {
    const rarest = await rarestJudged(page);
    await find(page, rarest.key);
    assert.equal((await tableKeys(page))[0], rarest.key);
  });

  await step('the opened row and its evidence stay through a sort', async () => {
    await find(page, 'th');
    await page.locator('tr[data-key]').nth(1).click();
    const opened = await page.locator('tr.selected').getAttribute('data-key');
    for (let i = 0; i < 2; i++) {
      await sortBy(page, 'Errors');
      assert.equal(await page.locator('tr.selected').getAttribute('data-key'), opened);
      assert.equal(await explained(page), asShown(opened));
    }
  });

  await step('the sequence found in full comes first, whatever the order and the 200 shown', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    await find(page, 'e');
    await sortBy(page, 'Seen');   // the rarest first: e, the most seen, would be past the 200 shown
    assert.equal(await sortedColumn(page), 'Seen ascending');
    const keys = await tableKeys(page);
    assert.equal(keys.length, 200);
    assert.equal(keys[0], 'e');
    assert.deepEqual(await seenCounts(page).then((seen) => seen.slice(1)), (await seenCounts(page)).slice(1).sort((a, b) => a - b));
    await find(page, '');
  });

  await step('typing in the find field does not pile up click handlers', async () => {
    const handlers = () => page.evaluate(() => window.FT.ui.activeScreen().actions.length);
    await find(page, '');
    const before = await handlers();
    for (const text of ['t', 'th', 'the', 'th', 't', '']) await find(page, text);
    assert.equal(await handlers(), before);
  });

  await step('a sort by a column that has gone (Movement, the layout cleared) falls back to the group order', async () => {
    await saveSettings(page, { layoutText: THORNIUM });
    try {
      await nav(page, 'insights/focus');
      await openAllSequences(page);
      await sortBy(page, 'Movement');
    } finally { await saveSettings(page, { layoutText: '' }); }
    await nav(page, 'home');
    await nav(page, 'insights/focus');
    assert.equal(await sortedColumn(page), 'Seen descending');
  });

  await step('by keyboard only: / finds, Esc leaves the field, j and Enter open a row, Enter and Space on a heading sort', async () => {
    await nav(page, 'insights/focus');
    if (await isOpen(page, 'allseq')) await page.locator('#allseq > summary').click();
    await page.locator('h1').focus();
    const rarest = await rarestJudged(page);
    await page.keyboard.press('/');
    assert.equal(await activeId(page), 'seqfind');
    await page.keyboard.type(rarest.key);
    await page.keyboard.press('Escape');
    assert.notEqual(await activeId(page), 'seqfind');
    assert.ok((await tableKeys(page)).every((k) => k.includes(rarest.key)));
    const inTable = () => page.evaluate(() => !!document.activeElement.closest('#allseq tr[data-key]'));
    for (let i = 0; i < 12 && !(await inTable()); i++) await page.keyboard.press('j');   // past the focus list above
    const row = await page.evaluate(() => document.activeElement.closest('tr').dataset.key);
    assert.ok(row.includes(rarest.key), row);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
    assert.equal(await explained(page), asShown(row));
    await page.keyboard.press('/');
    await page.keyboard.type(rarest.key);   // in place of the text there, selected
    assert.equal(await page.locator('#seqfind').inputValue(), rarest.key);
    await page.keyboard.press('Tab');
    assert.equal(await activeId(page), 'seqsort-sequence');
    await page.keyboard.press('Enter');
    assert.equal(await sortedColumn(page), 'Sequence ascending');
    assert.equal(await activeId(page), 'seqsort-sequence');
    await page.keyboard.press(' ');
    assert.equal(await sortedColumn(page), 'Sequence descending');
    await page.keyboard.press('?');
    assert.match(await page.locator('#keyhelp').textContent(), /\/Find a sequence/);
    await page.keyboard.press('Escape');
  });

  await step('in the find field, ↓ moves to the first result and Enter opens the sequence typed in full', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    const focusedKey = () => page.evaluate(() => document.activeElement.closest('[data-key]').dataset.key);
    await find(page, '');   // and the focus in the field
    await page.keyboard.type('h');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focusedKey(), 'h');
    await page.keyboard.press('/');
    await page.keyboard.type('th');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
    assert.equal(await explained(page), 'th');
    const few = await page.evaluate(() => { const all = window.FT.ui.app.trainer.evaluate().all; return Object.keys(all).find((k) => all[k].state === 'insufficient' && !k.includes(' ')); });
    await page.keyboard.press('/');
    await page.keyboard.type(few);
    await page.keyboard.press('Enter');
    assert.equal(await explained(page), few);
    await find(page, '');
  });

  await step('Esc in a field closes the key list first, and leaves the field at the next press', async () => {
    await nav(page, 'insights/focus');
    await openAllSequences(page);
    await page.locator('h1').focus();
    await page.keyboard.press('?');
    await page.locator('#keyhelp').waitFor();
    await page.locator('#seqfind').focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#keyhelp').count(), 0);
    assert.equal(await activeId(page), 'seqfind');
    await page.keyboard.press('Escape');
    assert.notEqual(await activeId(page), 'seqfind');
  });

  await step('phone width: the find field and the sorting headings are at least 44 px tall, the headings 44 px wide', async () => {
    await page.setViewportSize(PHONE);
    try {
      await nav(page, 'insights/focus');
      await openAllSequences(page);
      const small = await page.locator('#seqfind, #allseq .sorthead').evaluateAll((els) =>
        els.filter((el) => { const box = el.getBoundingClientRect(); return box.height < 44 || box.width < 44; }).map((el) => el.id || el.textContent));
      assert.deepEqual(small, []);
    } finally { await page.setViewportSize(DESKTOP); }
  });

  await closePage(page);
}
