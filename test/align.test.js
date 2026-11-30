'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');
const { stream } = require('./helpers/typing');
const { near } = require('./helpers/assert');

// Functionality: character-level error analysis of the input stream
// (Wobbrock & Myers 2006; MacKenzie & Soukoreff 2002; Soukoreff & MacKenzie 2003).
// Typing notation: test/helpers/typing.js.

const FT = load();
const A = (p, s) => FT.align.analyzeWord(p, stream(s));
const errs = (r) => plain(r.events.filter((e) => e.type !== 'none').map((e) => [e.type, e.corrected, e.pos, e.expected ?? null, e.actual ?? null]));
const firstErr = (r) => plain(r.targets.map((x) => x.err));
const swapsOf = (r) => r.events.filter((e) => e.type === 'transpose');
const swapEvents = (r) => plain(swapsOf(r).map((e) => [e.pos, e.expected, e.actual, e.corrected, e.gap ?? 0]));

test('a perfectly typed word has only correct keystrokes', () => {
  const r = A('cat ', 'cat ');
  assert.deepEqual(plain(r.counts), { C: 4, INF: 0, IF: 0, F: 0 });
  assert.deepEqual(errs(r), []);
  assert.deepEqual(firstErr(r), [0, 0, 0, 0]);
});

test('a corrected substitution is kept as an error of the first attempt', () => {
  const r = A('cat ', 'cx<at ');
  assert.deepEqual(plain(r.counts), { C: 4, INF: 0, IF: 1, F: 1 });
  assert.deepEqual(errs(r), [['sub', true, 1, 'a', 'x']]);
  assert.deepEqual(firstErr(r), [0, 1, 0, 0]);
});

test('an uncorrected substitution', () => {
  const r = A('cat ', 'cbt ');
  assert.deepEqual(plain(r.counts), { C: 3, INF: 1, IF: 0, F: 0 });
  assert.deepEqual(errs(r), [['sub', false, 1, 'a', 'b']]);
});

test('an uncorrected insertion does not cascade into substitutions', () => {
  const r = A('cats ', 'caxts ');
  assert.deepEqual(errs(r), [['ins', false, 2, null, 'x']]);
  assert.deepEqual(firstErr(r), [0, 0, 1, 0, 0]);
  assert.equal(r.counts.C, 5);
  assert.equal(r.counts.INF, 1);
});

test('an uncorrected omission does not cascade', () => {
  const r = A('cats ', 'cts ');
  assert.deepEqual(errs(r), [['omit', false, 1, 'a', null]]);
  assert.deepEqual(firstErr(r), [0, 1, 0, 0, 0]);
});

test('a corrected omission (typing the next letter early, then fixing)', () => {
  const r = A('cat ', 'ct<at ');
  assert.deepEqual(errs(r), [['omit', true, 1, 'a', null]]);
  assert.deepEqual(firstErr(r), [0, 1, 0, 0]);
});

test('correct letters erased and retyped are corrected no-errors', () => {
  const r = A('cat ', 'cax<<at ');
  // 'a' was right, then erased: a corrected no-error. 'x' was wrong.
  assert.deepEqual(errs(r), [['sub', true, 2, 't', 'x']]);
  assert.equal(r.counts.IF, 2);
  assert.equal(r.counts.F, 2);
  assert.deepEqual(firstErr(r), [0, 0, 1, 0]);
});

test('adjacent swapped letters are tagged as a transposition', () => {
  const r = A('form ', 'from ');
  assert.deepEqual(plain(swapsOf(r).map((e) => e.pos)), [1, 2]);
});

test('a substitution by a letter occurring later in the word is premature', () => {
  const r = A('stand ', 'sdand ');
  const sub = r.events.find((e) => e.type === 'sub');
  assert.equal(sub.premature, true);
  const r2 = A('stand ', 'sxand ');
  assert.equal(r2.events.find((e) => e.type === 'sub').premature, false);
});

// Design choice: a letter typed early is one of the next 3 letters after the
// intended press; the separator is not one of them.
const premature = (p, typed, macros = []) => FT.align.analyzeWord(p, stream(typed), { macros }).events.find((e) => e.type === 'sub').premature;
test('a letter typed early is one of the next 3 letters after the intended press', () => {
  assert.equal(premature('strand ', 'snrand '), true);     // n, 3 letters on
  assert.equal(premature('strand ', 'sdrand '), false);    // d, 4 letters on
  assert.equal(premature('inside ', 'enside '), false);
  assert.equal(premature('the ', 'hhe ', ['th']), false);  // h belongs to the th press itself
  assert.equal(premature('then ', 'nhen ', ['th']), true); // n, 2 letters after the th press
});

test('a separator typed early is not a letter typed early', () => {
  assert.equal(premature('sun ', 's n '), false);
});

test('ambiguous alignments are weighted by 1/number of alignments', () => {
  // P="aab", T="ab": the omitted 'a' can be either of the two.
  const r = A('aab ', 'ab ');
  const om = r.events.filter((e) => e.type === 'omit');
  assert.ok(om.length >= 1);
  const total = om.reduce((s, e) => s + e.w, 0);
  near(total, 1);
  near(r.counts.INF, 1);
});

test('each target position records the time of its first attempt', () => {
  const r = A('cat ', 'cx<at ');
  assert.deepEqual(plain(r.targets.map((x) => x.t)), [0, 100, 400, 500]);
});

test('an omission right before the word-ending space', () => {
  const r = A('cat ', 'ca ');
  assert.deepEqual(errs(r), [['omit', false, 2, 't', null]]);
  assert.deepEqual(firstErr(r), [0, 0, 1, 0]);
});

test('ambiguous first-attempt errors are shared between candidate positions', () => {
  const r = A('aab ', 'ab ');
  assert.deepEqual(firstErr(r), [0.5, 0.5, 0, 0]);
});

test('a word abandoned with a space keeps its trailing omissions', () => {
  const r = A('cats ', 'c ');
  assert.equal(r.events.filter((e) => e.type === 'omit').length, 3);
  assert.equal(r.counts.INF, 3);
});

// Functionality: one key action = one mistake. Letters of one wrong press, on
// the typed side (th key) or the target side (a missed th press), count as one
// error, shared between the positions they cover.
const AP = (p, typed, macros = ['th']) => FT.align.analyzeWord(p, stream(typed), { macros });
const total = (r) => r.targets.reduce((a, x) => a + x.err, 0);

test('th pressed for y in "you": only y is wrong, one error', () => {
  const r = AP('you ', '[th]ou ');
  assert.deepEqual(plain(r.targets.map((x) => x.err)), [1, 0, 0, 0]);
});

test('a single key for a th press in "the": t and h share one error, e matches', () => {
  const r = AP('the ', 'xe ');
  assert.deepEqual(plain(r.targets.map((x) => x.err)), [0.5, 0.5, 0, 0]);
  assert.equal(total(AP('the ', 'xe ', [])), 2);   // without the multi-letter key: two letters, two errors
});

test('th pressed for "we" in "wet" is one error, corrected or not', () => {
  assert.equal(total(AP('wet ', '[th]<<wet ')), 1);
  assert.equal(total(AP('wet ', '[th]et ')), 1);
});

test('a declared th key sending two fast keystrokes counts as one press too', () => {
  const st = [{ k: 'c', ch: 't', t: 100, g: 1 }, { k: 'c', ch: 'h', t: 105, g: 2 }, { k: 'b', t: 300 }, { k: 'b', t: 400 },
    ...Array.from('wet ').map((ch, i) => ({ k: 'c', ch, t: 500 + i * 100, g: 3 + i }))];
  assert.equal(total(FT.align.analyzeWord('wet ', st, { macros: ['th'] })), 1);
  assert.equal(total(FT.align.analyzeWord('wet ', st, { macros: [] })), 2);
});

test('ordinary errors are unchanged by press grouping', () => {
  assert.deepEqual(plain(AP('cat ', 'cbt ').targets.map((x) => x.err)), [0, 1, 0, 0]);
  assert.equal(total(AP('to ', '[th]<<to ')), 1);
});

// Functionality: the word on screen compares by position, press by press
// (user decision), so a red letter stays where the mistake was made; one mark
// per wrong press, and extra letters at the end.
const DW = (word, typed, macros, committed) => plain(FT.align.displayWord(word, stream(typed), { macros, committed }));
const statuses = (d) => d.positions.map((x) => x.status).join(' ');

test('display: th typed for y in "you" marks only y', () => {
  const d = DW('you', '[th]ou', ['th']);
  assert.equal(statuses(d), 'bad ok ok');
  assert.deepEqual(d.extras, []);
});

test('display: a single key for the th press marks t and h as one group', () => {
  const d = DW('the', 'xe', ['th']);
  assert.equal(statuses(d), 'bad bad ok');
  assert.equal(d.positions[0].group, d.positions[1].group);
  assert.notEqual(d.positions[0].group, null);
});

test('display: letters are compared by position, extra ones shown at the end', () => {
  const d = DW('cat', 'caat', []);
  assert.equal(statuses(d), 'ok ok bad');
  assert.deepEqual(d.extras, ['t']);
});

test('display: a red letter stays where the mistake was made as the word goes on', () => {
  const red = (typed) => statuses(DW('number', typed, [])).split(' ').map((x, i) => (x === 'bad' ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(red('u'), [0]);
  assert.deepEqual(red('un'), [0, 1]);
  assert.deepEqual(red('unm'), [0, 1]);
});

test('display: a multi-letter key spelled out letter by letter is compared letter by letter', () => {
  assert.equal(statuses(DW('The', 'The', ['th'])), 'ok ok ok');
  assert.equal(statuses(DW('The', 'T', ['th'])), 'ok untyped untyped');
  assert.equal(statuses(DW('the', 'tx', ['th'])), 'ok bad untyped');
  assert.deepEqual(DW('The', 'The', ['th']).extras, []);
});

test('display: a space typed before the end of the word shows as a wrong letter where it was typed', () => {
  assert.equal(statuses(DW('the', 'th ', [])), 'ok ok bad');
});

test('display: letters on either side of an erased one are separate presses', () => {
  const stream = [{ k: 'c', ch: 't', t: 100, g: 1 }, { k: 'c', ch: 'x', t: 105, g: 2 }, { k: 'b', t: 110 }, { k: 'c', ch: 'h', t: 115, g: 3 }];
  assert.equal(statuses(plain(FT.align.displayWord('tea', stream, { macros: ['th'] }))), 'ok bad untyped');
});

test('display: a partly typed word leaves the rest untyped and puts the cursor after the typing', () => {
  const d = DW('cat', 'ca', []);
  assert.equal(statuses(d), 'ok ok untyped');
  assert.equal(d.cursor, 2);
  const e = DW('cat', 'caat', []);
  assert.equal(e.cursor, 4);   // c a [a] t
});

test('display: mistakes involving a multi-letter press are flagged as press marks, ordinary ones are not', () => {
  assert.equal(DW('you', '[th]ou', ['th']).positions[0].press, true);
  const the = DW('the', 'xe', ['th']);
  assert.deepEqual([the.positions[0].press, the.positions[1].press], [true, true]);
  assert.equal(DW('cat', 'cbt', ['th']).positions[1].press, false);
});

// ---- review findings on press-based errors ----
test('display, word in progress: a wrong first letter shows as a red letter, not an extra in front', () => {
  const d = DW('cat', 'x', []);
  assert.equal(statuses(d), 'bad untyped untyped');
  assert.deepEqual(d.extras, []);
  assert.equal(d.cursor, 1);
});

test('display, word in progress: the th key alone for "you" already marks y', () => {
  const d = DW('you', '[th]', ['th']);
  assert.equal(statuses(d), 'bad untyped untyped');
  assert.deepEqual(d.extras, []);
});

test('correcting a wrong th press does not blame the next letter', () => {
  assert.deepEqual(plain(AP('you ', '[th]<<you ').targets.map((x) => x.err)), [1, 0, 0, 0]);
  assert.deepEqual(plain(AP('you ', '[th]<ou ').targets.map((x) => x.err)), [1, 0, 0, 0]);
});

test('target-press grouping does not depend on the alignment: separate wrong presses stay separate', () => {
  assert.equal(total(AP('the ', 'hte ')), 1);       // two separate keys swapped: one transposition
  assert.equal(total(AP('the ', 'xye ')), 2);       // two separate wrong presses for the th key
  assert.equal(total(AP('the ', 'xe ')), 1);        // one key where the th key was meant
});

test('stream entries without an input group are separate presses', () => {
  const st = Array.from('cxyt ').map((ch, i) => ({ k: 'c', ch, t: i * 100 }));
  assert.deepEqual(plain(FT.presses.ids(st, [])), [0, 1, 2, 3, 4]);
  // nothing absorbed: x and y are two mistakes; the two equally good readings
  // (x for a and y for t, or both x and y at a) are weighted 1/2 each
  assert.equal(total(FT.align.analyzeWord('cat ', st, { macros: [] })), 1.5);
});

test('display: a press whose extra letter was erased is not marked as a multi-letter press', () => {
  const d = DW('yo', '[th]<o', ['th']);
  assert.equal(d.positions[0].status, 'bad');
  assert.equal(d.positions[0].press, false);
});

// Functionality: two adjacent letters typed in swapped order are one mistake,
// a transposition (Salthouse 1986 counts it as a single error), whether it was
// corrected or not, and it is never reported as substitutions.
test('swapped letters left in the text are one error', () => {
  const r = A('people ', 'poeple ');
  assert.equal(total(r), 1);
  assert.equal(swapsOf(r).length, 2);
});

test('swapped letters erased and retyped are one transposition, not a substitution further on', () => {
  const r = A('people ', 'poe<<eople ');
  assert.equal(total(r), 1);
  assert.deepEqual(swapEvents(r), [[1, 'e', 'o', true, 0], [2, 'o', 'e', true, 0]]);
  assert.equal(r.events.filter((e) => e.type === 'sub').length, 0);
});

test('the user\'s "people": a wrong first key, then a swap, are two mistakes and no p→e', () => {
  const r = A('people ', 'wo<<poe<<eople ');
  assert.equal(total(r), 2);
  assert.ok(!r.events.some((e) => e.type === 'sub' && e.expected === 'p' && e.actual === 'e'));
  assert.ok(r.events.some((e) => e.type === 'sub' && e.expected === 'p' && e.actual === 'w'));
});

test('a doubled letter is not a swap', () => {
  const r = A('book ', 'bok<ok ');
  assert.equal(swapsOf(r).length, 0);
});

// Review findings on transpositions.
test('crossed letters after a wrong prefix are not a swap', () => {
  const r = A('people ', 'xoeple ');
  assert.equal(swapsOf(r).length, 0);
  assert.ok(total(r) > 2.5); // three readings, weighted over the equally good alignments (1/N)
});

test('a second swap in a word is found after the first one, when erased and retyped', () => {
  const r = A('other ', 'toeh<<<<other ');
  assert.equal(total(r), 2);
  assert.ok(!r.events.some((e) => e.type === 'sub'));
});

test('a swap partly erased and retyped is still one swap', () => {
  const r = A('people ', 'poe<eple ');
  assert.equal(total(r), 1);
  assert.ok(swapsOf(r).length > 0);
});

// Functionality: two letters with one letter between them typed in swapped
// order ("vil" for "liv") are one mistake too, a transposition across the
// letter between (gap 1), not a substitution and a letter typed early.
test('letters swapped around the letter between, erased and retyped, are one transposition', () => {
  const r = A('living, ', 'vil<<<living, ');
  assert.equal(total(r), 1);
  assert.deepEqual(swapEvents(r), [[0, 'l', 'v', true, 1], [2, 'v', 'l', true, 1]]);
  assert.equal(r.events.filter((e) => e.type === 'sub').length, 0);
});

test('letters swapped around the letter between, left in the text, are one transposition', () => {
  const r = A('long ', 'nolg ');
  assert.equal(total(r), 1);
  assert.deepEqual(swapEvents(r), [[0, 'l', 'n', false, 1], [2, 'n', 'l', false, 1]]);
});

test('a letter typed early and another wrong letter two on are no swap: two errors, as before', () => {
  const r = A('living ', 'vixing ');
  assert.equal(total(r), 2);
  assert.deepEqual(swapEvents(r), []);
  assert.deepEqual(plain(r.events.filter((e) => e.type === 'sub').map((e) => [e.pos, e.actual, e.premature])), [[0, 'v', true], [2, 'x', false]]);
});

// The letter between is a press: a declared multi-letter key between the
// swapped letters is one, and letters of one such key are never swapped
// around each other.
test('with the th key declared, letters swapped around a th press are one transposition, erased or not', () => {
  const erased = AP('other ', 'e[th]o<<<<other ');
  assert.equal(total(erased), 1);
  assert.deepEqual(swapEvents(erased), [[0, 'o', 'e', true, 1], [3, 'e', 'o', true, 1]]);
  const left = AP('other ', 'e[th]or ');
  assert.equal(total(left), 1);
  assert.deepEqual(swapEvents(left), [[0, 'o', 'e', false, 1], [3, 'e', 'o', false, 1]]);
});

test('with the th key declared, a letter of the th key is not swapped around the other', () => {
  assert.deepEqual(swapEvents(AP('the ', 'eht ')), []);
});

test('a multi-letter press is not a swapped letter, even when its first letter is the one swapped', () => {
  assert.deepEqual(swapEvents(AP('itch ', 'ihc[th] ')), []);
  assert.deepEqual(swapEvents(AP('itch ', 'ihc[th]<<<<tch ')), []);
});

test('adjacent swapped letters are still a transposition without a gap', () => {
  assert.deepEqual(swapEvents(A('form ', 'from ')), [[1, 'o', 'r', false, 0], [2, 'r', 'o', false, 0]]);
});

test('the same letter on either side of the letter between is no swap', () => {
  for (const [word, typed] of [['eye ', 'eye<<<eye '], ['ere ', 'ere<<<ere ']]) {
    const r = A(word, typed);
    assert.deepEqual(swapEvents(r), [], typed);
    assert.equal(total(r), 0, typed);
  }
});

test('outer letters swapped around a wrong letter between are no swap', () => {
  assert.equal(total(A('living ', 'vxl<<<living ')), 3);
  assert.deepEqual(swapEvents(A('long ', 'nxlg ')), []);
});

// Design choice: around a repeated letter ("lla" for "all"), a swap ties with
// one letter moved two places; either reading is one movement error.
test('letters swapped around a repeated letter, left in the text, are one swap', () => {
  for (const [word, typed, at] of [['all ', 'lla ', [0, 2]], ['will ', 'wlli ', [1, 3]], ['been ', 'eebn ', [0, 2]]]) {
    const r = A(word, typed);
    assert.equal(total(r), 1, typed);
    assert.deepEqual(swapEvents(r).map((e) => e[0]), at, typed);
  }
});

test('an erased swap mid-word, then a later correction, leaves no omission behind', () => {
  const r = A('living ', 'liniv<<<vi<<<iving ');
  assert.equal(total(r), 1);
  assert.deepEqual(errs(r).filter(([type]) => type === 'omit'), []);
});

test('a letter of an erased swap retyped after a partial erase is compared with its own position', () => {
  const r = A('living ', 'vil<v<<<living ');
  assert.equal(total(r), 1);
  assert.deepEqual(errs(r).filter(([type]) => type === 'sub'), []);
});

test('the letter between an erased swap keeps its own first attempt: its time and keystroke', () => {
  const typed = stream('vil<<<living, ');
  const between = FT.align.analyzeWord('living, ', typed).targets[1];
  assert.equal(between.t, typed[1].t);
  assert.equal(between.idx, 1);
});

// A keystroke is a letter of one swap at most: the first one found (design
// choice). A swap found again at the same two positions, its second letter
// retyped, is the same swap.
test('a swap that would share a keystroke with an earlier one is not a second swap', () => {
  const retyped = A('all ', 'la<la ');
  assert.equal(total(retyped), 2);
  assert.deepEqual(swapEvents(retyped).map((e) => e[0]), [0, 1]);
  const chained = A('abca ', 'bacb ');
  assert.equal(total(chained), 2);
  assert.deepEqual(swapEvents(chained).map((e) => e[0]), [0, 1]);
});

// Separator slips are kept apart (FT.subs): a separator is never a swapped letter.
test('a separator is never a swapped letter, next to the letter or around the letter between', () => {
  assert.deepEqual(swapEvents(A('ton ', 't no<<<on ')), []);
  assert.deepEqual(swapEvents(A('of ', 'o f<<f ')), []);
  assert.deepEqual(swapEvents(A('of ', 'o f')), []);
});

test('with the th key declared, a letter of the th key is not swapped around a letter two on', () => {
  assert.deepEqual(swapEvents(AP('thin ', 'tnih ')), []);
});

test('after an early letter is erased, the next attempt is compared with the right position', () => {
  const r = A('cat ', 'ct<ta<<at ');
  assert.equal(total(r), 1);
  assert.ok(!r.events.some((e) => e.type === 'sub' && e.expected === ' '));
  const r2 = A('cat ', 'ct<ax<<at ');
  assert.ok(!r2.events.some((e) => e.type !== 'none' && e.expected === ' '));
});

// Functionality: a word ended early after a wrong start (user decision) is
// one omission, shown with its missing letters red.
test('a word ended early after a left-out letter is one error, the left-out one', () => {
  assert.equal(total(AP('also ', 'aso ', [])), 1);
});

test('a word ended early after a left-out letter shows the rest of the word red', () => {
  assert.equal(statuses(DW('also', 'aso ', [], true)), 'ok bad bad bad');
});

test('a word ended early shows every letter it never got red, and its separator is not a letter', () => {
  assert.equal(statuses(DW('then', 'tx ', [], true)), 'ok bad bad bad');
  assert.equal(statuses(DW('end.', 'ed\n', [], true)), 'ok bad bad bad');
});

test('a word still being typed keeps an early space as a typed letter', () => {
  assert.equal(statuses(DW('the', 'th ', [], false)), 'ok ok bad');
});
