'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: contrast words for a confirmed slip pair (x typed where y
// was intended), inside targeted practice: minimal pairs from the corpus
// (same position, same neighbours), both members, mixed with the other words.
const FT = load();
const english = FT.corpus.get('en');

// ---------- minimal pairs from the corpus ----------
const pairsOf = (intended, typed) => plain(english.minimalPairs(intended, typed, FT.contrast.RANKS).map((p) => p.word + '/' + p.partner));

test('minimal pairs for d typed where t was due are common words that differ only there', () => {
  const found = pairsOf('t', 'd');
  ['to/do', 'town/down', 'foot/food', 'heat/head', 'hat/had', 'tie/die'].forEach((p) => assert.ok(found.includes(p), p + ' in ' + found.join(' ')));
});

test('minimal pairs for n typed where l was due are common words that differ only there', () => {
  const found = pairsOf('l', 'n');
  ['line/nine', 'light/night', 'lot/not', 'low/now', 'file/fine'].forEach((p) => assert.ok(found.includes(p), p + ' in ' + found.join(' ')));
});

test('both members of a minimal pair are common words, never obscure ones', () => {
  for (const [intended, typed] of [['t', 'd'], ['l', 'n']]) {
    english.minimalPairs(intended, typed, FT.contrast.RANKS).forEach((p) => {
      assert.ok(english.rankOf(p.word) < FT.contrast.RANKS && english.rankOf(p.partner) < FT.contrast.RANKS, p.word + '/' + p.partner);
    });
  }
  // names and abbreviations that a longer reach would take in
  ['chat/chad', 'tan/dan', 'hart/hard'].forEach((p) => assert.ok(!pairsOf('t', 'd').includes(p), p));
  ['til/tin', 'cal/can', 'walt/want'].forEach((p) => assert.ok(!pairsOf('l', 'n').includes(p), p));
});

test('a minimal pair keeps the position and the neighbours: one occurrence is replaced, the most common pairs first', () => {
  const c = FT.corpus.fromList(['the', 'tent', 'dent', 'tend', 'ten', 'den']);
  assert.deepEqual(plain(c.minimalPairs('t', 'd', 100)), [
    { word: 'tent', partner: 'dent', rank: 2 }, { word: 'tent', partner: 'tend', rank: 3 }, { word: 'ten', partner: 'den', rank: 5 }]);
});
