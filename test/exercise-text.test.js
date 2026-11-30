'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: the instruction card says what the code does.
const FT = load();
const text = (type, settings = {}) => FT.exercises.instructions(type, settings);

test('the bursts card states the target, the round times and the accuracy that counts', () => {
  const t = text('bursts');
  assert.match(t.goal, new RegExp(Math.round((FT.bursts.START_ABOVE - 1) * 100) + '% above'));
  assert.match(t.goal, new RegExp(FT.exercises.BURST_ROUND_MS / 1000 + ' seconds.*' + FT.exercises.BURST_REST_MS / 1000));
  assert.match(t.counts, new RegExp(FT.bursts.MIN_ACC * 100 + '% accuracy'));
});

test('the relaxed card states what the vocabulary is judged against, and its floor', () => {
  const counts = text('relaxed').counts;
  assert.match(counts, new RegExp('at most ' + FT.difficulty.TUNING.growAtMost + '\u00d7 the errors of your ' + FT.difficulty.EASIEST_RANKS + ' most common words'));
  assert.match(counts, new RegExp('or fewer than ' + FT.difficulty.TUNING.fewErrors * 100 + '% errors'));
  assert.match(counts, new RegExp('never goes below the ' + FT.difficulty.TUNING.min + ' most common words'));
});

test('the prose card mentions unaccented letters only when they are accepted', () => {
  assert.match(text('prose', { accents: true }).goal, /unaccented/);
  assert.doesNotMatch(text('prose', { accents: false }).goal, /unaccented/);
});

// The targeted card for an exercise with these sequences and slip pairs.
const targeted = (targets, contrast) => FT.exercises.instructions('targeted', {}, { targets: targets.map((key) => ({ key })), contrast });
const EI_OU = [{ intended: 'e', typed: 'i' }, { intended: 'o', typed: 'u' }];
const sentences = (s) => s.split(/(?<=\.) /).length;

test('the targeted card with contrast words says calmly that it mixes in words that help tell the letters apart, and asks for accuracy before speed in one goal sentence', () => {
  const card = targeted(['th'], EI_OU);
  assert.match(card.counts, /, and mixes in words that help you tell e from i and o from u\.$/);
  assert.doesNotMatch(card.goal + card.counts, /differ by one letter|mix up/);   // slip-context words differ by more
  assert.match(card.goal, /accuracy before speed/);
  assert.equal(sentences(card.goal), sentences(targeted(['th'], []).goal));
});

test('the targeted card names three slip pairs as a list', () => {
  assert.match(targeted(['th'], EI_OU.concat({ intended: 't', typed: 'd' })).counts, /tell e from i, o from u and t from d\.$/);
});

test('the targeted card with contrast words and no sequences to train does not mention sequences, nor says the same twice', () => {
  const card = targeted([], EI_OU);
  assert.doesNotMatch(card.goal + card.counts, /sequence/);
  assert.match(card.counts, /words that help you tell e from i and o from u/);
  assert.doesNotMatch(card.goal, /tell|mix up/);
});

test('the targeted card without contrast words says nothing of slips', () => {
  for (const exercise of [undefined, { targets: [{ key: 'th' }], contrast: [] }]) {
    const card = FT.exercises.instructions('targeted', {}, exercise);
    assert.match(card.goal, /sequences in your focus list/);
    assert.doesNotMatch(card.goal + card.counts, /tell|swap|accuracy before speed/, JSON.stringify(exercise));
  }
});
