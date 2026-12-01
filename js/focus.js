// Today's focus: what the training works on first, as one quiet line. The
// first kind that applies: slip pairs in contrast training (FT.contrast),
// sequences with more errors, checks that are due, slower sequences
// (FT.stages.trainingTargets, errors before slowness). Design choice: the
// order follows what targeted practice gives most room to, and the line
// names the first FOCUS_ITEMS of its kind.
(function (FT) {
  'use strict';
  var FOCUS_ITEMS = 2;
  var KINDS = ['contrast', 'errors', 'checks', 'smoother'];

  var sequences = function (list) { return list.map(function (t) { return { key: t.key }; }); };
  var CHOICES = [
    { kind: 'contrast', items: function (o) { return o.contrastPairs.map(function (p) { return { intended: p.expected, typed: p.actual }; }); } },
    { kind: 'errors', items: function (o) { return sequences(o.targets.filter(function (t) { return t.errors && !t.due; })); } },
    { kind: 'checks', items: function (o) { return sequences(o.targets.filter(function (t) { return t.due; })); } },
    { kind: 'smoother', items: function (o) { return sequences(o.targets.filter(function (t) { return t.state === 'hesitant' && !t.errors && !t.due; })); } },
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

  FT.focus = { today: today, KINDS: KINDS, FOCUS_ITEMS: FOCUS_ITEMS };
})(globalThis.FT);
