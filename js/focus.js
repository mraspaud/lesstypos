// Today's focus: what today's run works on first, as one quiet line (user
// decision: a focus line). The first kind that applies: slip pairs in
// contrast training (FT.contrast), sequences with more errors, checks that
// are due, slower sequences (FT.stages.trainingTargets, errors before
// slowness), the words you stumble on (FT.words, trained in targeted
// practice, those an exercise would pick), each only when a step of today's
// run trains it. Design
// choices: this order, and naming the first FOCUS_ITEMS of its kind.
(function (FT) {
  'use strict';
  var FOCUS_ITEMS = 2;

  // The sequences in training for their errors, not for a due check.
  function withErrors(t) { return t.errors && !t.due; }
  function sequencesWhere(test) {
    return function (o) { return o.targets.filter(test).map(function (t) { return { key: t.key }; }); };
  }
  // Each kind with the steps that train it: contrast words and the words
  // you stumble on come in targeted practice, the sequences' words in
  // relaxed and targeted practice.
  var SEQUENCE_STEPS = ['relaxed', 'targeted'];
  var CHOICES = [
    { kind: 'contrast', steps: ['targeted'], items: function (o) { return o.contrastPairs.map(function (p) { return { intended: p.expected, typed: p.actual }; }); } },
    { kind: 'errors', steps: SEQUENCE_STEPS, items: sequencesWhere(withErrors) },
    { kind: 'checks', steps: SEQUENCE_STEPS, items: sequencesWhere(function (t) { return t.due; }) },
    { kind: 'smoother', steps: SEQUENCE_STEPS, items: sequencesWhere(function (t) { return t.state === 'hesitant' && !t.due; }) },
    { kind: 'words', steps: ['targeted'], items: function (o) { return FT.words.forExercise(o.wordTargets || []).map(function (t) { return { key: t.key }; }); } },
  ];

  // o: { targets, wordTargets (the trainer's), contrastPairs (the
  // trainer's, those in training), steps (the types of today's steps) }. Returns { kind, items }
  // or null.
  function today(o) {
    for (var i = 0; i < CHOICES.length; i++) {
      var trainedToday = CHOICES[i].steps.some(function (type) { return o.steps.indexOf(type) >= 0; });
      var items = trainedToday ? CHOICES[i].items(o) : [];
      if (items.length) return { kind: CHOICES[i].kind, items: items.slice(0, FOCUS_ITEMS) };
    }
    return null;
  }

  // A focus read from storage (a saved run): kept only when it is of a known
  // kind with items of its shape, reduced to their fields; null otherwise.
  var ITEM_FIELDS = { contrast: ['intended', 'typed'], errors: ['key'], checks: ['key'], smoother: ['key'], words: ['key'] };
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
