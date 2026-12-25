'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: the Sequences page says which keys the keyboard sends late
// and what that means for their judgement.
const FT = load();

test('the late-key note lists the keys, space as ␣, and says what is still judged', () => {
  const html = FT.fmt.lateNote([' ', 'e', 'n', 'r']);
  assert.match(html, /␣/);
  assert.match(html, /<span class="seq">e<\/span>, <span class="seq">n<\/span> and <span class="seq">r<\/span>/);
  assert.match(html, /speed is not judged/);
  assert.match(html, /errors are/);
});

test('no late keys, no note', () => {
  assert.equal(FT.fmt.lateNote([]), '');
  assert.equal(FT.fmt.lateNote(undefined), '');
});

test('the storage line gives sessions and statistics sizes', () => {
  assert.equal(FT.fmt.storageLine({ sessions: 12, sessionBytes: 2.5 * 1048576, profileBytes: 400 * 1024 }),
    '12 exercises take 2.5 MB; statistics derived from them take 400 KB.');
  assert.equal(FT.fmt.storageLine({ sessions: 1, sessionBytes: 900, profileBytes: 0 }), '1 exercise takes 1 KB; statistics derived from them take 0 KB.');
});

// Functionality: one name per thing. A sequence's training stage and the
// model's judgement used the same words ("weak"); each now has its own label,
// and the Focus page explains them in one legend.
test('stages and judgements have distinct, plain labels', () => {
  assert.equal(FT.fmt.stageLabel('weak'), 'in training');
  assert.equal(FT.fmt.stageLabel('mastered'), 'mastered');
  assert.equal(FT.fmt.stateLabel('weak'), 'more errors');
  assert.equal(FT.fmt.stateLabel('hesitant'), 'slower');
  assert.equal(FT.fmt.stateLabel('emerging'), 'not yet confirmed');
  assert.match(FT.fmt.stagePill('weak'), /class="pill weak"[^>]*>in training</);
  assert.match(FT.fmt.statePill('hesitant'), />slower</);
  const legend = FT.fmt.statusLegend().toLowerCase();
  for (const w of ['in training', 'improving', 'consolidating', 'mastered', 'slower', 'more errors', 'not yet confirmed']) assert.ok(legend.includes(w), w);
});

// A sequence worse but not confirmed: worse on 1 day so far (a day with
// at least 3 occurrences of it), with more errors in a sequence of 3 or 4
// characters typed too little, or replicated but outside the posterior FDR
// set of its kind (FT.judgement).
test('the legend says a sequence is not yet confirmed when worse on 1 day with at least 3 occurrences so far or not yet clearly enough', () => {
  assert.match(FT.fmt.statusLegend(), /<b>Not yet confirmed<\/b>: worse, but on 1 day with at least 3 occurrences so far, [^.]*or not yet clearly enough among the many sequences judged at once\./);
});

test('the legend says more errors in a sequence of 3 or 4 characters with fewer than 40 occurrences, recent ones counting most, are not yet confirmed', () => {
  assert.match(FT.fmt.statusLegend(), /<b>Not yet confirmed<\/b>: [^.]*so far, or, for more errors in a sequence of 3 or 4 characters, fewer than 40 occurrences so far \(recent ones count most\), or /);
});

test('the legend says a flagged sequence is worse on at least 2 separate days', () => {
  assert.match(FT.fmt.statusLegend(), /<b>Slower<\/b> or <b>more errors<\/b>: credibly worse than the shorter sequence in other words, on at least 2 separate days\./);
});

test('a sequence on the waiting list is labelled waiting its turn, and the legend says why and what follows', () => {
  assert.equal(FT.fmt.stageLabel('waiting'), 'waiting its turn');
  assert.match(FT.fmt.statusLegend(), /<b>Waiting its turn<\/b>: [^.]*not practised for 14 days[^.]*, then joins training \(in training, or improving if its recent typing shows it fixed\)/);
});

test('the legend says an improving sequence was shown fixed by its recent typing, or by all its typing while that is too thin', () => {
  assert.match(FT.fmt.statusLegend(), /<b>Improving<\/b>: shown fixed by its recent typing \(its last 20 or more occurrences, on at least 2 days; all its typing while it has less\), still practised\./);
});

// Functionality: consolidation counts calendar days (FT.stages), and the
// Focus page says so: when the next check is due, and what mastered needs.
test('the next check of a consolidating sequence is said in days from today', () => {
  const nextCheck = (due) => FT.fmt.nextCheck({ name: 'consolidating', interval: 4, due }, 100);
  assert.equal(nextCheck(98), 'next check today');
  assert.equal(nextCheck(100), 'next check today');
  assert.equal(nextCheck(101), 'next check tomorrow');
  assert.equal(nextCheck(104), 'next check in 4 days');
  assert.equal(FT.fmt.nextCheck({ name: 'improving' }, 100), '');
});

test('the legend says consolidation checks come after growing numbers of days, and what mastered needs', () => {
  const legend = FT.fmt.statusLegend();
  assert.match(legend, /<b>Consolidating<\/b>: checked again after 1, 2, 4, 8… days: each passed check doubles the days since the last check, so a check passed after a break waits twice that break; several exercises on one day count as one day\./);
  assert.match(legend, /<b>Mastered<\/b>: passed a check at least 7 days after its first passed check, so on at least 2 separate days; on schedule that is the 4th check, after about two weeks of passed checks\. Checked rarely\./);
});

// Functionality: the change of an item on each effect measure (FT.effect),
// in the unit it is read in: points of errors or slips, per cent of time.
test('a change in errors or slips reads in points, a change in time in per cent', () => {
  assert.equal(FT.fmt.effectChange('errors', -0.0123), '−1.23 pts');
  assert.equal(FT.fmt.effectChange('slips', 0.004), '+0.40 pts');
  assert.equal(FT.fmt.effectChange('time', Math.log(1.05)), '+5.0%');
  assert.equal(FT.fmt.effectChange('time', Math.log(0.9)), '−10.0%');
  assert.equal(FT.fmt.effectChange('errors', null), '–');
});

// Functionality: summaries and the focus list say in one line what changed
// and why a sequence is trained.
test('one sentence on the vocabulary decision', () => {
  assert.equal(FT.fmt.vocabSentence({ action: 'advance', reasons: ['accuracy 99.7% over 180 words'] }, 1650),
    'Vocabulary grows to the 1,650 most common words: accuracy 99.7% over 180 words.');
  assert.equal(FT.fmt.vocabSentence({ action: 'hold', reasons: ['effort 4 of 5'] }, 900), 'Vocabulary stays at the 900 most common words: effort 4 of 5.');
  assert.equal(FT.fmt.vocabSentence(null, 900), '');
});

test('a focus reason names the comparison', () => {
  assert.equal(FT.fmt.focusReason({ hesitant: true, latRel: 1.62, parent: 'ea' }), 'slower: ×1.6 against <span class="seq">ea</span> elsewhere');
  assert.equal(FT.fmt.focusReason({ weak: true, errorRate: 0.04, parentErrorRate: 0.012, parent: 'n' }), 'more errors: 4.0% against 1.2% for <span class="seq">n</span> elsewhere');
  assert.equal(FT.fmt.focusReason({ hesitant: true, latRel: 1.3, parent: null }), 'slower: ×1.3 against all your typing');
  assert.equal(FT.fmt.focusReason({ latRel: 1.04, parent: 'a' }, 'improving'), 'improving: ×1.0 against <span class="seq">a</span> now');
});

// Functionality: why a sequence is, or is not yet, confirmed (the Sequences
// page), for errors and time apart (FT.judgement.explain): replicated on
// enough days, seen on too few, or left out of the set of its kind with
// the probability of a deficit that matters, which the set reads.
const explained = (why) => ({ state: 'emerging', flagged: { errors: false, time: false }, unconfirmed: { errors: null, time: null },
  errorDays: null, latencyDays: null, minDays: 2, minDayN: 3, pWorseMatters: 0.5, latency: { pSlowerMatters: 0.5 }, ...why });
const AGAINST = FT.fmt.seq('r');

test('a sequence left out of the set for time says so, with the probability that it is slower by enough to matter', () => {
  const text = FT.fmt.confirmation(explained({ unconfirmed: { errors: null, time: 'set' }, latencyDays: 3, latency: { pSlowerMatters: 0.62 } }), AGAINST);
  assert.match(text, /^Slower than <span class="seq">r<\/span> on 3 separate days, but not yet clearly slower by enough to matter \(probability 62%\)\./);
  assert.match(text, /among the many sequences judged at once/i);
  assert.doesNotMatch(text, /thousands/);
});

test('a sequence left out of the set for errors says so, with the probability of enough more errors to matter', () => {
  const text = FT.fmt.confirmation(explained({ unconfirmed: { errors: 'set', time: null }, errorDays: 2, pWorseMatters: 0.81 }), AGAINST);
  assert.match(text, /^More errors than <span class="seq">r<\/span> on 2 separate days, but not yet clearly enough more to matter \(probability 81%\)\./);
});

test('an error deficit seen on too few days is said so beside a deficit in time left out of the set', () => {
  const text = FT.fmt.confirmation(explained({ unconfirmed: { errors: 'days', time: 'set' }, errorDays: 1, latencyDays: 2 }), AGAINST);
  assert.match(text, /More errors than <span class="seq">r<\/span> on 1 day with at least 3 occurrences so far; it needs 2 such days before it is trained, so one unusual day cannot fill the training list\./);
  assert.match(text, /Slower than <span class="seq">r<\/span> on 2 separate days, but not yet clearly slower/);
});

test('a flagged sequence names the days of each measure it is flagged on, and what is not yet confirmed besides', () => {
  const text = FT.fmt.confirmation(explained({ state: 'hesitant', flagged: { errors: false, time: true }, unconfirmed: { errors: 'days', time: null },
    errorDays: 1, latencyDays: 4 }), AGAINST);
  assert.match(text, /^Slower than <span class="seq">r<\/span> on 4 separate days\. More errors than <span class="seq">r<\/span> on 1 day with at least 3 occurrences so far/);
});

test('a deficit on no day yet says a day counts only with 3 or more occurrences of the sequence', () => {
  const text = FT.fmt.confirmation(explained({ unconfirmed: { errors: 'days', time: null }, errorDays: 0 }), AGAINST);
  assert.equal(text, 'More errors than <span class="seq">r</span> in all its typing, but not yet on a day with at least 3 occurrences: a day counts only when the sequence comes 3 or more times that day, and it needs 2 such days before it is trained, so one unusual day cannot fill the training list.');
});

test('more errors in a sequence of 3 or 4 characters typed too little say how much typing it needs and has', () => {
  const text = FT.fmt.confirmation(explained({ unconfirmed: { errors: 'typing', time: null }, errorDays: 3, n: 26.4, minErrNLong: 40, minErrOrder: 3 }), AGAINST);
  assert.equal(text, 'More errors than <span class="seq">r</span> on 3 separate days, but a sequence of 3 or 4 characters needs 40 or more occurrences before its errors are confirmed: 26 so far, the recent ones counting most.');
});

test('a sequence just short of the typing its errors need never reads as reaching it', () => {
  const text = FT.fmt.confirmation(explained({ unconfirmed: { errors: 'typing', time: null }, errorDays: 3, n: 39.6, minErrNLong: 40, minErrOrder: 3 }), AGAINST);
  assert.match(text, /: 39 so far, the recent ones counting most\.$/);
});

test('the evidence of a judged sequence counts its occurrences, rounded down, and says recent ones count most', () => {
  assert.equal(FT.fmt.evidenceCount({ n: 39.6, sessions: 5 }), '39 occurrences across 5 sessions, the recent ones counting most.');
  assert.equal(FT.fmt.evidenceCount({ n: 12, sessions: 1 }), '12 occurrences in 1 session, the recent ones counting most.');
});

test('a sequence with nothing to confirm has no confirmation line', () => {
  assert.equal(FT.fmt.confirmation(explained({ state: 'ok' }), AGAINST), '');
});

test('a daily-training step runs every day or on its weekdays, Monday first', () => {
  assert.equal(FT.fmt.schedule({ type: 'bursts' }), 'every day');
  assert.equal(FT.fmt.schedule({ type: 'bursts', days: [4, 1] }), 'on Mon, Thu');
  assert.equal(FT.fmt.schedule({ type: 'bursts', days: [0, 6] }), 'on Sat, Sun');
});

test('a rest day says when the next training is', () => {
  assert.equal(FT.fmt.restDay(4), 'No training planned today; next on Thu.');
});

test('the daily training’s minutes: in total, or today’s, and what a lighter day leaves out', () => {
  assert.equal(FT.fmt.programmeMinutes({ minutes: 20 }), '20 minutes in total.');
  assert.equal(FT.fmt.programmeMinutes({ minutes: 17, today: true }), '17 minutes today.');
  assert.equal(FT.fmt.programmeMinutes({ minutes: 14, today: true, leftOut: ['bursts', 'targeted'] }), '14 minutes today, a lighter day without speed bursts or targeted practice.');
});

test('Train counts the suggestions in the singular and the plural', () => {
  assert.equal(FT.fmt.suggestionCount(1), '1 suggestion for your daily training');
  assert.equal(FT.fmt.suggestionCount(2), '2 suggestions for your daily training');
});

// Functionality: words you stumble on (FT.words) in the Focus list: a
// quiet "word" marker and one line on why, against what its letters
// predict; their confirmation reads as a sequence's, for a word.
test('a word’s focus reason compares it with what its letters predict', () => {
  assert.equal(FT.fmt.wordReason({ weak: true, typed: { n: 14, errors: 10, expected: 2.2 } }), 'errors on 10 of 14 times typed, about 2 expected from its letters');
  assert.equal(FT.fmt.wordReason({ hesitant: true, latRel: 1.62, typed: { n: 14, errors: 1, expected: 2 } }), '1.6× slower than its letters predict');
  assert.equal(FT.fmt.wordReason({ latRel: 1.04, typed: { n: 30, errors: 2, expected: 2 } }, 'improving'), 'improving: ×1.0 against its letters now');
});

// The training summary's sentence on the Focus list: what is in it, led by
// its first three, then what changed stage in the exercise.
test('the summary counts the sequences and the words in the Focus list, and names the first of each', () => {
  const keys = (...k) => k.map((key) => ({ key }));
  assert.equal(FT.fmt.focusListSentence({ targets: keys('nt', 'oun', 'ea', 'ts '), words: keys('young', 'dwarfs') }),
    'Focus list: 4 sequences, led by <span class="seq">nt</span>, <span class="seq">oun</span>, <span class="seq">ea</span>; 2 words, led by <span class="seq">young</span>, <span class="seq">dwarfs</span>.');
  assert.equal(FT.fmt.focusListSentence({ targets: [], words: keys('young') }), 'Focus list: 1 word, led by <span class="seq">young</span>.');
  assert.equal(FT.fmt.focusListSentence({ targets: keys('nt'), words: [] }), 'Focus list: 1 sequence, led by <span class="seq">nt</span>.');
  assert.equal(FT.fmt.focusListSentence({ targets: [], words: [] }), 'Nothing in the focus list yet.');
});

test('the summary names what changed stage, the sequences first, then the words', () => {
  const text = FT.fmt.focusListSentence({ targets: [], words: [{ key: 'young' }],
    changes: [{ key: 'nt', from: 'weak', to: 'improving' }], wordChanges: [{ key: 'young', from: null, to: 'weak' }] });
  assert.equal(text, 'Focus list: 1 word, led by <span class="seq">young</span>. <span class="seq">nt</span> in training → improving, the word <span class="seq">young</span> now in training.');
});

test('a day number reads as the local date it numbers, day and month', () => {
  [Date.UTC(2026, 0, 2, 12), Date.UTC(2026, 6, 15, 23, 30), Date.UTC(2026, 11, 31, 0, 30)].forEach((t) =>
    assert.equal(FT.fmt.dayDate(FT.days.number(t)), new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })));
});

test('a waiting sequence, or a word held back for one, says that practising it yourself keeps it in the comparison, counted as practised by you', () => {
  assert.equal(FT.fmt.practisedByYou('it'), 'If you practise it yourself before then, it stays in the comparison under Progress: Is training helping?, counted as practised by you.');
  assert.equal(FT.fmt.practisedByYou('the sequences it waits for'),
    'If you practise it yourself before then, the sequences it waits for stay in the comparison under Progress: Is training helping?, counted as practised by you.');
});

test('a word held back says which sequences wait, and until when', () => {
  const day = FT.fmt.dayDate;
  assert.equal(FT.fmt.wordWaits([{ key: 'bea', until: 20000 }]), 'waits while <span class="seq">bea</span> is on the waiting list (until ' + day(20000) + ')');
  assert.equal(FT.fmt.wordWaits([{ key: 'bea', until: 20000 }, { key: 'eau', until: 20003 }]),
    'waits while <span class="seq">bea</span> and <span class="seq">eau</span> are on the waiting list (until ' + day(20003) + ')');
  const many = ['be', 'ti', 'if', 'fu'].map((key, i) => ({ key, until: 20000 + i }));
  assert.equal(FT.fmt.wordWaits(many), 'waits while <span class="seq">be</span>, <span class="seq">ti</span> and 2 more sequences are on the waiting list (until ' + day(20003) + ')');
  assert.match(FT.fmt.wordWaits(many.slice(0, 3)), /and 1 more sequence are/);
});

test('a word is marked as a word', () => {
  assert.equal(FT.fmt.wordMarker(), '<span class="pill">word</span>');
});

test('a word’s confirmation speaks of the word and of words', () => {
  const why = explained({ kind: 'word', minDayN: 2, unconfirmed: { errors: 'days', time: 'set' }, errorDays: 0, latencyDays: 2 });
  const text = FT.fmt.confirmation(why, 'its letters predict');
  assert.match(text, /^More errors than its letters predict in all its typing, but not yet on a day with at least 2 occurrences: a day counts only when the word comes 2 or more times that day/);
  assert.match(text, /Slower than its letters predict on 2 separate days, but not yet clearly slower/);
  assert.match(text, /Among the many words judged at once/);
});
