'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: measuring whether training helps (FT.effect). A random half
// of the newly confirmed items waits before it is trained (a waiting-list
// control), and the change of trained items is compared with the change of
// waiting ones over the same days, in words the trainer did not choose.
const FT = load();

const letters = 'abcdefghijklmnopqrstuvwxyz ';
const sequenceKeys = () => Array.from(letters).flatMap((a) => Array.from(letters).map((b) => FT.effect.itemKey.sequence(a + b)));

test('the waiting list takes about half of the items, drawn at random', () => {
  const keys = sequenceKeys(), waiting = keys.filter(FT.effect.waits).length;
  assert.ok(Math.abs(waiting / keys.length - 0.5) < 0.05, waiting + ' of ' + keys.length);
});

test('whether an item waits depends on its key only, so a rebuild draws the same', () => {
  const keys = sequenceKeys(), again = load();
  assert.deepEqual(keys.map((k) => again.effect.waits(k)), keys.map((k) => FT.effect.waits(k)));
});

test('a sequence and a slip pair have keys of their own', () => {
  assert.notEqual(FT.effect.itemKey.sequence('tn'), FT.effect.itemKey.pair('t', 'n'));
  assert.notEqual(FT.effect.itemKey.pair('t', 'n'), FT.effect.itemKey.pair('n', 't'));
});
