// The rows of a table, sorted by a column and found by what was typed in a
// find field. Pure.
(function (FT) {
  'use strict';

  // The rows in the order of value(row): numbers numerically, text
  // alphabetically; descending reverses it. Rows with equal values keep their
  // order, and rows without a value come last.
  function sort(rows, value, descending) {
    var missing = function (v) { return v == null || v !== v; };
    var valued = rows.map(function (r) { return { row: r, value: value(r) }; });   // each value worked out once
    return valued.sort(function (a, b) {
      var x = a.value, y = b.value;
      if (missing(x) || missing(y)) return missing(x) - missing(y);
      var order = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return descending ? -order : order;
    }).map(function (v) { return v.row; });
  }
  // The text sought by what was typed in a find field: ␣ and _ stand for the
  // space, as sequences show it (FT.fmt.seq).
  function findText(typed) { return typed.replace(/[␣_]/g, ' '); }
  function findMatches(text, typed) { return text.indexOf(findText(typed)) >= 0; }

  FT.rows = { sort: sort, findText: findText, findMatches: findMatches };
})(globalThis.FT);
