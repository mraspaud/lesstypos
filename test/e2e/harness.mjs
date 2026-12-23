// Shared harness of the end-to-end checks: one Chromium, a fresh page (with
// its own storage) per themed file, the steps' report, and the gestures most
// steps share: starting an exercise, typing it, rating its effort.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const url = 'file://' + path.join(root, 'index.html');
export const shots = process.env.SHOTS;
export const DESKTOP = { width: 1100, height: 800 };
export const PHONE = { width: 390, height: 800 };

let browser = null;
const errors = [];
const report = { passed: 0, failed: 0 };

export async function launch() { browser = await chromium.launch(); }
export async function close() { await browser.close(); }
export const scriptErrors = () => errors.slice();
export const results = () => Object.assign({}, report);

export async function step(name, fn) {
  try { await fn(); report.passed++; console.log('ok -', name); }
  catch (e) { report.failed++; console.log('not ok -', name); console.log(e); process.exitCode = 1; }
}

// ---------- pages ----------
const EFFORT_QUESTION = 'Overall, how hard did that exercise feel?';
export const ready = (page) => page.waitForFunction(() => window.FT && window.FT.ui && window.FT.ui.app.trainer);

// A new page in its own browser context, so its storage starts empty.
// cards: whether instruction cards come before exercises (off, so steps type at once).
// The web fonts are answered empty, so no step waits on the network.
// The page's clock starts at today's local noon and runs on from there, so
// the exercises a run seeds and types fall on the same local days whenever
// it runs, never across a midnight.
const WEB_FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const localNoonToday = () => { const noon = new Date(); noon.setHours(12, 0, 0, 0); return noon; };
export async function freshPage({ viewport = DESKTOP, colorScheme = 'light', cards = false } = {}) {
  const context = await browser.newContext({ viewport, colorScheme });
  await context.clock.install({ time: localNoonToday() });
  await context.route(WEB_FONTS, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await ready(page);
  await showCards(page, cards);
  return page;
}
export async function closePage(page) { await page.context().close(); }
export async function reload(page) { await page.reload(); await ready(page); }

// Waits until fn, run in the page, resolves to something truthy. For waits on
// stored state: page.waitForFunction takes a returned promise as truthy at once.
export async function untilResolved(page, fn, arg, { timeout = 5000 } = {}) {
  const t0 = Date.now();
  while (!(await page.evaluate(fn, arg))) {
    if (Date.now() - t0 > timeout) throw new Error('not resolved within ' + timeout + ' ms: ' + fn.toString().slice(0, 160));
    await new Promise((r) => setTimeout(r, 50));
  }
}
export const nav = (page, route) => page.evaluate((r) => window.FT.ui.go(r), route);
// Goes to a route and waits until its screen is drawn afresh (some draw once their data has loaded).
export async function navDrawn(page, route) {
  await page.evaluate(() => { document.getElementById('notice').dataset.stale = '1'; });   // every drawing starts with a new notice
  await nav(page, route);
  await page.waitForFunction(() => document.getElementById('notice') && !document.getElementById('notice').dataset.stale);
}
export const showCards = (page, on) => page.evaluate(async (v) => { window.FT.ui.app.settings.showInstructions = v; await window.FT.ui.saveSettings(); }, on);
// Settings changed and saved as the settings page would.
export const saveSettings = (page, change) => page.evaluate(async (c) => { Object.assign(window.FT.ui.app.settings, c); await window.FT.ui.saveSettings(); }, change);
export const history = (page) => page.evaluate(() => window.FT.ui.app.trainer.history());
export const historyLength = (page) => page.evaluate(() => window.FT.ui.app.trainer.history().length);
export const current = (page) => page.evaluate(() => window.FT.ui.app.current);
export const activeId = (page) => page.evaluate(() => document.activeElement.id);
// The buttons and fold summaries on view (not folded away): their ids, or their text.
export const visibleControls = (page) => page.evaluate(() => [...document.querySelectorAll('#view button, #view summary')]
  .filter((el) => el.checkVisibility()).map((el) => el.id || el.textContent.replace(/\s+/g, ' ').trim()));
export const isOpen = (page, id) => page.locator('#' + id).evaluate((d) => d.open);
export const exportBackup = (page) => page.evaluate(() => window.FT.ui.app.store.exportAll().then((d) => JSON.parse(JSON.stringify(d))));
export async function importBackup(page, backup, mode = 'replace') {
  await page.evaluate(async ([d, m]) => { await window.FT.ui.app.store.importAll(d, { mode: m }); await window.FT.ui.reloadFromStore(m === 'merge'); }, [backup, mode]);
}

// ---------- the daily training ----------
// After a daily training today, home offers reading on Enter and the
// training under More; steps about the training start it afresh with
// whichever is there.
export const START_TRAINING = /Start daily training|Start today's training over|Daily training again/;
const steps = (types, minutes = 0.1) => types.map((type) => ({ type, minutes, enabled: true }));
export async function setProgramme(page, types, minutes) {
  await saveSettings(page, { programme: { name: 'test', steps: steps(types, minutes) }, programmeRun: null });
  await page.evaluate(() => { window.FT.ui.app.run = null; });
}
// Runs fn with a daily-training definition (step objects), restoring the
// default afterwards even when fn fails.
export async function withProgramme(page, stepList, fn) {
  const reset = (st) => { const a = window.FT.ui.app; a.settings.programme = st && { name: 'test', steps: st }; a.settings.programmeRun = null; a.run = null; };
  await page.evaluate(reset, stepList);
  try { await fn(); } finally { await page.evaluate(reset, null); }
}
export async function startTraining(page) {
  await nav(page, 'home');
  const primary = page.locator('#primary');
  if (START_TRAINING.test(await primary.textContent())) { await primary.click(); return; }
  await openMore(page);
  await page.locator('#more').getByRole('button', { name: START_TRAINING }).first().click();
}
// Opens the fold (a <details>) with this id, if it is closed.
export async function openFold(page, id) {
  if (!(await isOpen(page, id))) await page.locator('#' + id + ' > summary').click();
  await page.locator('#' + id + '[open]').waitFor();
}
// Home's other ways to train, folded under More (m).
export const openMore = (page) => openFold(page, 'more');
// A fold that is closed until its summary, focused, takes Enter.
export async function opensWithKeyboard(page, id) {
  if (await isOpen(page, id)) throw new Error(id + ' is open before it is asked');
  await page.locator('#' + id + ' > summary').focus();
  await page.keyboard.press('Enter');
  await page.locator('#' + id + '[open]').waitFor();
}
// The training summary opens in its tags box: Escape leaves it unsaved, then Enter is Done.
// The links to the GitHub Sponsors page on view.
export const SPONSOR_URL = 'https://github.com/sponsors/mraspaud';
export const sponsorLinks = (page) => page.locator('a[href="' + SPONSOR_URL + '"]:visible');
export async function leaveTrainingSummary(page) { await page.keyboard.press('Escape'); await page.keyboard.press('Enter'); }

// Home has drawn its way into the book, wherever it is: under More until
// today's training is done, then on Enter.
export const readingOffered = (page, text = /Continue reading/) => page.locator('.home-start', { hasText: text }).waitFor({ state: 'attached' });

// ---------- exercises ----------
export async function startExercise(page, type, opts = {}) {
  await page.evaluate(([t, o]) => window.FT.ui.startExercise(t, o), [type, opts]);
  await page.locator('.w').first().waitFor();
}
export const untypedWords = (page, n) => page.evaluate((count) =>
  [...document.querySelectorAll('.w')].filter((e) => !e.querySelector('.ok,.bad,.extra')).slice(0, count).map((e) => e.textContent), n);
// Quotes typed as on a plain keyboard; the paragraph mark is typed as a space.
const asTyped = (w) => w.replace('¶', '').replace(/[‘’]/g, "'");
// Types the next n untyped words, each with a space.
export async function typeWords(page, n, delay = 5) {
  const words = await untypedWords(page, n);
  await page.keyboard.type(words.map(asTyped).join(' ') + ' ', { delay });
}
export async function typeNextWord(page, delay = 8) {
  const [w] = await untypedWords(page, 1);
  if (w == null) return false;
  await page.keyboard.type(asTyped(w) + ' ', { delay });
  return true;
}
// The timer has run out: it stays at 0:00 while the word in progress is finished.
export const timeIsUp = (page) => page.locator('#timer', { hasText: /\b0:00$/ }).waitFor({ state: 'attached' });
// Types the first letters of the next word (all of a short one), without its space; returns the word.
export async function beginNextWord(page) {
  const [w] = await untypedWords(page, 1);
  await page.keyboard.type(asTyped(w).slice(0, 2), { delay: 5 });
  return asTyped(w);
}
export const lastSession = (page) => page.evaluate(() => window.FT.ui.app.store.listSessions().then((l) => l[l.length - 1]));
export const lastEntry = async (page) => (await history(page)).at(-1);
// A word typed with a wrong first letter.
export const wrongFirstLetter = (w) => (w[0] === 'z' ? 'y' : 'z') + w.slice(1);
export const typedCount = (page) => page.evaluate(() => document.querySelectorAll('.w .l.ok, .w .l.bad').length);

// After an exercise ends, page keys are ignored until the typing stops (FT.input.keysInFlight).
export const keysSettled = (page) => page.waitForFunction(() => { const a = window.FT.ui.app; return !window.FT.input.keysInFlight(a.typingEndedAt, a.lastKeyInFlightAt, Date.now()); });
// Presses these keys in turn, one every 80 ms, for ms: typing on past an exercise's end.
export async function typeOnFor(page, ms, keys) {
  const t0 = Date.now();
  for (let i = 0; Date.now() - t0 < ms; i++) { await page.keyboard.press(keys[i % keys.length]); await page.waitForTimeout(80); }
}
export const TYPING_STOPPED_MS = 1200;   // longer than the pause that ends keys in flight
// The effort question takes keys once those in flight have settled.
export const effortReady = keysSettled;
export const effortQuestion = (page) => page.getByText(EFFORT_QUESTION);
// Types the next words until the effort question appears and takes keys.
export async function typeUntilEffort(page, limitMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < limitMs) {
    if (await effortQuestion(page).isVisible()) { await effortReady(page); return; }
    if (!(await typeNextWord(page))) await page.waitForFunction(() => window.FT.ui.app.current !== 'typing' || [...document.querySelectorAll('.w')].some((e) => !e.querySelector('.ok,.bad,.extra')));
  }
  throw new Error('exercise did not end');
}
// Answers the effort question once it takes keys ('0' skips).
export async function rateEffort(page, rating) {
  await effortQuestion(page).waitFor();
  await effortReady(page);
  await page.keyboard.press(String(rating));
}
// Pauses, saves, and answers the effort question.
export async function finishWithEffort(page, rating = 2) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Finish and save/ }).waitFor();
  await page.keyboard.press('Enter');
  await rateEffort(page, rating);
}
// A short relaxed exercise, typed, saved and rated; ends on its summary.
export async function practise(page, { words = 14, rating = 2 } = {}) {
  await startExercise(page, 'relaxed', { minutes: 1 });
  await typeWords(page, words);
  await finishWithEffort(page, rating);
  await page.getByText(/finished/).waitFor();
}
// Exercises whose sequences th, in, re, an, er and on cost errors on 2
// separate days, so they are confirmed and in training (opts as seedExercises').
export const seedWeakSequences = (page, opts = {}) =>
  seedExercises(page, { count: 4, words: 120, slips: 0.03, slipsAfter: ['th', 'in', 're', 'an', 'er', 'on'], days: 2, ...opts });
// Exercises with "beautiful" among their words, every 10th, slipping on a
// third of its letters, far more than its letters predict, on 2 separate
// days: a word you stumble on (FT.words), flagged and in training.
export const seedHardWord = (page, opts = {}) =>
  seedExercises(page, { count: 6, words: 120, slips: 0.01, mixIn: { word: 'beautiful', every: 10 }, hardWords: { beautiful: 0.3 }, days: 2, ...opts });
// Pauses the exercise on view and discards it.
export async function discard(page) { await page.keyboard.press('Escape'); await page.keyboard.press('Delete'); }

// ---------- stored state ----------
// Exercises typed and saved in the page as the typing screen would, without
// the keyboard: words typed at an uneven pace with a few corrected slips.
// opts: { count, type, words, slips (share of letters), slipsAfter (pairs whose
// second letter slips half the time: weak sequences), early (share of letters
// whose letter after next is typed first, then erased: premature slips),
// confusions ({ e: 'w' }: a key typed for a letter, confusionRate of the time,
// then erased), mixIn ({ word, every }: that word after every `every` words
// drawn), hardWords ({ word: share }: that share of its letters slips), effort, run, tags,
// set (a benchmark set), seed, ago (how long before the last minutes they were typed, in ms),
// days (the local days they are spread over, as evenly as they divide, the last one today) }.
// They are typed a minute apart, up to ago ms before the page's now, which
// starts at local noon (freshPage), each day's at the same time of day.
export async function seedExercises(page, opts = {}) {
  const o = Object.assign({ count: 1, type: 'relaxed', words: 60, slips: 0.04, slipsAfter: [], early: 0, confusions: {}, confusionRate: 0.1, swapsAround: [], targets: null, mixIn: null, hardWords: {},
    effort: 2, run: null, tags: null, set: null, seed: 1, ago: 0, days: 1 }, opts);
  await page.evaluate(async (o) => {
    const FT = window.FT, U = FT.ui, app = FT.ui.app, rng = FT.rng(o.seed);
    const before = (await app.store.listSessions()).length;
    // The words are drawn as the app draws them, by a trainer seeded with
    // o.seed instead of the clock, so the same seed draws the same words.
    const drawer = () => FT.trainer.create({ profile: app.trainer.profile(), settings: app.trainerSettings, seed: o.seed });
    for (let i = 0; i < o.count; i++) {
      const ex = drawer().newExercise({ type: o.type, run: o.run });
      const drawn = ex.words.slice(0, o.words);
      if (o.mixIn) for (let at = o.mixIn.every; at <= drawn.length; at += o.mixIn.every + 1) drawn.splice(at, 0, { word: o.mixIn.word, source: 'frontier' });
      const session = FT.session.create(o.targets || drawn, { equivalence: U.equivalence(), macros: U.macros() });
      let t = 1000;
      const press = (data) => session.input({ kind: 'text', data, t: (t += 90 + rng() * 120) });
      for (const w of session.state().words.slice()) {
        Array.from(w.target).forEach((ch, i) => {
          const weak = i > 0 && o.slipsAfter.includes(w.target[i - 1] + ch);
          const later = w.target[i + 2];
          if (o.swapsAround.includes(w.target.slice(i, i + 3))) {   // the outer two swapped, then erased
            Array.from(later + w.target[i + 1] + ch).forEach(press);
            for (let k = 0; k < 3; k++) session.input({ kind: 'back', t: (t += 150) });
          }
          if (o.confusions[ch] && rng() < o.confusionRate) { press(o.confusions[ch]); session.input({ kind: 'back', t: (t += 150) }); }
          else if (o.early && later && later !== ch && later !== w.target[i + 1] && rng() < o.early) { press(later); session.input({ kind: 'back', t: (t += 150) }); }
          else if (rng() < (weak ? 0.5 : o.hardWords[w.target] || o.slips)) { press(ch === 'z' ? 'x' : 'z'); session.input({ kind: 'back', t: (t += 150) }); }
          press(ch);
        });
        press(' ');
      }
      const daysBefore = o.days - 1 - Math.floor(i * o.days / o.count);
      const typed = { type: o.type, startedAt: FT.days.add(Date.now() - o.ago - (o.count - i) * 60e3, -daysBefore), words: session.state().words.filter((w) => w.committed), keys: [],
        firstKeyAt: 1000, pauses: [], opts: { run: o.run }, text: null, rounds: null, textFinished: false };
      const info = U.recordExercise(typed);
      if (o.tags) info.raw.tags = o.tags;
      if (o.set) info.raw.set = o.set;
      info.effort = o.effort;
      U.saveExercise(info);
    }
    await new Promise((resolve) => {
      const saved = () => app.store.listSessions().then((l) => (l.length >= before + o.count ? resolve() : setTimeout(saved, 20)));
      saved();
    });
  }, o);
}
// A text for prose, stored (and made the current one unless current: false).
export async function seedText(page, text, { current = true } = {}) {
  await page.evaluate(async ([t, c]) => {
    const app = window.FT.ui.app;
    await app.store.saveText(Object.assign({ addedAt: Date.now(), pos: 0 }, t));
    if (c) { app.settings.currentText = t.id; await window.FT.ui.saveSettings(); }
  }, [text, current]);
}
export const storedText = (page, id) => page.evaluate((i) => window.FT.ui.app.store.getText(i), id);
export async function removeTexts(page) {
  await page.evaluate(async () => {
    for (const t of await window.FT.ui.app.store.listTexts()) await window.FT.ui.app.store.deleteText(t.id);
    window.FT.ui.app.settings.currentText = null;
  });
}
// Clears the record that stored chapter openings were cased, so the next start-up cases them.
export const forgetOpeningsCased = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lesstypos');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction('kv', 'readwrite');
    tx.objectStore('kv').delete('openingsCased');
    tx.oncomplete = () => { open.result.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  };
}));
// A layout with multi-letter keys (th, qu), as typed in Settings: Keyboard.
export const THORNIUM = 'z b w h g " : . / j x @\n( s c n t k , a e i m )\n[ f p l d v = u o y th ]\nqu r space \'\n' +
  '0 0 1 2 3 3 6 6 7 8 9 9\n0 0 1 2 3 3 6 6 7 8 9 9\n0 0 1 2 3 3 6 6 7 8 9 9\n4 4 5 5';
// Shorter burst rounds and benchmark trials (0 keeps the real lengths).
export const testTimings = (page, t) => page.evaluate((x) => Object.assign(window.FT.ui.testing, x), t);
export const realTimings = (page) => testTimings(page, { burstRoundMs: 0, burstRestMs: 0, benchmarkMinutes: 0 });
