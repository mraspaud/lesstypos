'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

// Functionality: the rows of a table are found by what was typed in a find
// field and sorted by a column, by one set of pure helpers.
const FT = load();
const R = FT.rows;

test('a find field matches the text that contains what was typed, everything while it is empty', () => {
  assert.equal(R.findMatches('beau', 'eau'), true);
  assert.equal(R.findMatches('eat', 'eau'), false);
  assert.equal(R.findMatches('eat', ''), true);
});

test('a find field takes ␣ and _ for the space that sequences show as ␣', () => {
  for (const typed of ['e a', 'e␣a', 'e_a']) assert.equal(R.findMatches('the at', typed), true, typed);
  assert.equal(R.findMatches('thea', 'e_a'), false);
  assert.equal(R.findText('␣th_'), ' th ');
});

const byValue = (r) => r.value;
const names = (rows) => rows.map((r) => r.name).join(' ');

test('rows sort by a column: numbers numerically, text alphabetically, descending in reverse', () => {
  const numbers = [{ name: 'ten', value: 10 }, { name: 'nine', value: 9 }, { name: 'hundred', value: 100 }];
  assert.equal(names(R.sort(numbers, byValue)), 'nine ten hundred');
  assert.equal(names(R.sort(numbers, byValue, true)), 'hundred ten nine');
  assert.deepEqual([...R.sort(['the', 'an', 'b'], (k) => k)], ['an', 'b', 'the']);
});

test('sorted rows keep their order among equal values, with missing values last either way', () => {
  const rows = [{ name: 'x', value: 1 }, { name: 'none', value: null }, { name: 'y', value: 1 }, { name: 'nan', value: NaN }, { name: 'z', value: 2 }];
  assert.equal(names(R.sort(rows, byValue)), 'x y z none nan');
  assert.equal(names(R.sort(rows, byValue, true)), 'z x y none nan');
  assert.equal(names(rows), 'x none y nan z');
});
