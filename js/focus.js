// Today's focus: what the training works on first, as one quiet line. The
// first kind that applies: slip pairs in contrast training (FT.contrast),
// sequences with more errors, checks that are due, slower sequences
// (FT.stages.trainingTargets, errors before slowness). Design choice: the
// order follows what targeted practice gives most room to, and the line
// names the first FOCUS_ITEMS of its kind.
(function (FT) {
  'use strict';
  var FOCUS_ITEMS = 2;

  // The sequences in training for their errors, not for a due check.
  function withErrors(t) { return t.errors && !t.due; }
  function sequencesWhere(test) {
    return function (o) { return o.targets.filter(test).map(function (t) { return { key: t.key }; }); };
  }
  var CHOICES = [
    { kind: 'contrast', items: function (o) { return o.contrastPairs.map(function (p) { return { intended: p.expected, typed: p.actual }; }); } },
    { kind: 'errors', items: sequencesWhere(withErrors) },
    { kind: 'checks', items: sequencesWhere(function (t) { return t.due; }) },
    { kind: 'smoother', items: sequencesWhere(function (t) { return t.state === 'hesitant' && !t.errors && !t.due; }) },
  ];

  // o: { targets (the trainer's), contrastPairs (the trainer's, those in
  // training) }. Returns { kind, items } or null.
  function today(o) {
    for (var i = 0; i < CHOICES.length; i++) {
      var items = CHOICES[i].items(o);
      if (items.length) return { kind: CHOICES[i].kind, items: items.slice(0, FOCUS_ITEMS) };
    }
    return null;
  }

  // A focus read from storage (a saved run): kept only when it is of a known
  // kind with items of its shape, reduced to their fields; null otherwise.
  var ITEM_FIELDS = { contrast: ['intended', 'typed'], errors: ['key'], checks: ['key'], smoother: ['key'] };
  function clean(f) {
    if (!f || typeof f !== 'object' || !ITEM_FIELDS[f.kind] || !Array.isArray(f.items) || !f.items.length) return null;
    var items = f.items.slice(0, FOCUS_ITEMS).map(function (item) { return cleanItem(item, ITEM_FIELDS[f.kind]); });
    return items.indexOf(null) < 0 ? { kind: f.kind, items: items } : null;
  }
  function cleanItem(item, fields) {
    if (!item || !fields.every(function (name) { return typeof item[name] === 'string' && item[name].length > 0; })) return null;
    var kept = {};
    fields.forEach(function (name) { kept[name] = item[name]; });
    return kept;
  }

  FT.focus = { today: today, withErrors: withErrors, clean: clean, FOCUS_ITEMS: FOCUS_ITEMS };
})(globalThis.FT);
