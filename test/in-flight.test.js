'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: keys still in flight when an exercise ends act on nothing.
// They are in flight for at least 1.5 s after the end, and until the typist
// has paused for 1 s (design choice); each key in flight extends the window.
const FT = load();
const inFlight = (o) => FT.input.keysInFlight(o.endedAt, o.lastKeyAt, o.now);
const END = 100000;

test('no exercise has ended (or an answer settled it): nothing is in flight', () => {
  assert.equal(inFlight({ endedAt: 0, lastKeyAt: 0, now: END }), false);
});

test('every key in the first 1.5 s after the end is in flight', () => {
  assert.equal(inFlight({ endedAt: END, lastKeyAt: 0, now: END + 1499 }), true);
  assert.equal(inFlight({ endedAt: END, lastKeyAt: 0, now: END + 1500 }), false);
});

test('keys typed on keep the window open until a 1 s pause', () => {
  assert.equal(inFlight({ endedAt: END, lastKeyAt: END + 1400, now: END + 2399 }), true);
  assert.equal(inFlight({ endedAt: END, lastKeyAt: END + 2900, now: END + 3800 }), true);
  assert.equal(inFlight({ endedAt: END, lastKeyAt: END + 2900, now: END + 3900 }), false);
});

test('a clock stepped back before the end or the last key leaves nothing in flight', () => {
  assert.equal(inFlight({ endedAt: END, lastKeyAt: END, now: END - 3600e3 }), false);
  assert.equal(inFlight({ endedAt: END, lastKeyAt: END + 5000, now: END + 4000 }), false);
});

test('only typing keys keep the window open: characters, space and Backspace, not Enter, Escape, Tab or modifiers', () => {
  for (const key of ['a', 'P', ' ', '.', 'é', 'Backspace']) assert.equal(FT.input.extendsFlight(key), true, key);
  for (const key of ['Enter', 'Escape', 'Tab', 'Shift', 'Control', 'ArrowDown']) assert.equal(FT.input.extendsFlight(key), false, key);
});
