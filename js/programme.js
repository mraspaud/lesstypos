// Training programmes: an ordered list of exercises with durations, each
// every day or on some local weekdays. The runner walks the steps enabled for
// its day, supports skip / repeat / finish early, and can be saved and
// resumed on the same day. Suggestions for it: js/suggestions.js.
(function (FT) {
  'use strict';
  var DEFAULT = { name: 'Daily training', steps: [
    { type: 'warmup', minutes: 2, enabled: true },
    { type: 'relaxed', minutes: 5, enabled: true },
    { type: 'bursts', minutes: 3, enabled: true },
    { type: 'prose', minutes: 7, enabled: true },
    { type: 'targeted', minutes: 3, enabled: true },
  ] };

  // A step's days, if any, are the local weekdays it runs on (0 for Sunday,
  // FT.days.weekday); without them it runs every day.
  function scheduledOn(step, day) { return !step.days || step.days.indexOf(FT.days.weekday(day)) >= 0; }
  function runsOn(step, day) { return step.enabled && (day == null || scheduledOn(step, day)); }
  // The first day after day with a step to run, within a week; null when none ever runs.
  function nextDay(def, day) {
    for (var d = day + 1; d <= day + 7; d++) if (stepsOn(def, d).length) return d;
    return null;
  }
  // The steps that run on day (a day number); every enabled one without it.
  function stepsOn(def, day) { return def.steps.filter(function (s) { return runsOn(s, day); }); }
  function totalMinutes(def, day) {
    return stepsOn(def, day).reduce(function (a, s) { return a + s.minutes; }, 0);
  }

  // A definition (or run) to change without touching the original.
  function copy(def) { return JSON.parse(JSON.stringify(def)); }

  var counter = 0;
  function newId() { return 'run-' + Date.now().toString(36) + '-' + (++counter).toString(36); }

  function runner(def, opts, state) {
    var st = state || { id: newId(), def: copy(def), day: opts.day, focus: opts.focus || null, index: -1, results: [], finished: false };
    function nextToday(from) {
      for (var i = from; i < st.def.steps.length; i++) if (runsOn(st.def.steps[i], st.day)) return i;
      return -1;
    }
    function moveOn(after) {
      st.index = nextToday(after + 1);
      if (st.index < 0) st.finished = true;
    }
    if (st.index === -1) st.index = nextToday(0);
    var api = {
      id: function () { return st.id; },
      current: function () { return st.finished || st.index < 0 ? null : Object.assign({ index: st.index }, st.def.steps[st.index]); },
      complete: function (result) {
        var c = api.current();
        if (!c) return;
        st.results.push(Object.assign({ type: c.type, index: c.index }, result));
        st.lastIndex = c.index;
        moveOn(c.index);
      },
      skip: function () {
        var c = api.current();
        if (!c) return;
        st.results.push({ type: c.type, index: c.index, skipped: true });
        moveOn(c.index);
      },
      repeat: function () {
        if (st.lastIndex == null) return;
        st.index = st.lastIndex; st.finished = false;
      },
      finishEarly: function () { st.finished = true; },
      done: function () { return st.finished; },
      results: function () { return st.results; },
      definition: function () { return st.def; },
      // Today's focus as the run started (FT.focus.today), or null.
      focus: function () { return st.focus || null; },
      upcoming: function () {
        return st.finished || st.index < 0 ? [] : st.def.steps.slice(st.index).filter(function (s) { return runsOn(s, st.day); });
      },
      toJSON: function () { return st; },
    };
    return api;
  }

  function resume(state, day) {
    if (!state || state.finished || state.day !== day) return null;
    return runner(state.def, { day: day }, state);
  }

  var STEP_TYPES = DEFAULT.steps.map(function (st) { return st.type; });
  var MIN_MINUTES = 0.5, MAX_MINUTES = 30;
  function cleanMinutes(m, fallback) {
    var n = Number(m);
    return isFinite(n) && n > 0 ? Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, n)) : fallback;
  }
  // A definition from storage or a backup, reduced to known step types.
  function clean(def) {
    if (!def || typeof def !== 'object' || !Array.isArray(def.steps)) return null;
    return { name: typeof def.name === 'string' ? def.name : DEFAULT.name, steps: def.steps.filter(function (st) {
      return st && STEP_TYPES.indexOf(st.type) >= 0;
    }).map(function (st) {
      var fallback = DEFAULT.steps[STEP_TYPES.indexOf(st.type)].minutes, days = cleanDays(st.days);
      var step = { type: st.type, minutes: cleanMinutes(st.minutes, fallback), enabled: st.enabled !== false };
      if (days) step.days = days;
      return step;
    }) };
  }
  // Distinct weekdays in order; none or all seven: every day (undefined).
  var WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
  function cleanDays(days) {
    if (!Array.isArray(days)) return undefined;
    var given = days.map(function (x) { return typeof x === 'string' && /^\d$/.test(x) ? +x : x; });
    var kept = WEEKDAYS.filter(function (d) { return given.indexOf(d) >= 0; });
    return kept.length && kept.length < WEEKDAYS.length ? kept : undefined;
  }
  // A saved run is kept only when it is whole and made of known steps; it is
  // returned cleaned like a definition.
  function cleanRun(run) {
    if (!run || typeof run !== 'object' || typeof run.id !== 'string' || !Number.isInteger(run.day) || !Array.isArray(run.results)) return null;
    var def = clean(run.def);
    if (!def || def.steps.length !== run.def.steps.length) return null;
    if (!Number.isInteger(run.index) || run.index < -1 || run.index >= def.steps.length) return null;
    if (!run.results.every(function (r) { return r && STEP_TYPES.indexOf(r.type) >= 0; })) return null;
    return Object.assign({}, run, { def: def, focus: FT.focus.clean(run.focus) });
  }

  // What home offers first. Practice spread over days is learnt better per
  // hour than extra practice the same day (Baddeley & Longman 1978, typing;
  // consolidation over hours and sleep: Brashers-Krug et al. 1996, Walker et
  // al. 2002, smaller in Pan & Rickard 2015), so after the day's training it
  // offers relaxed reading. Design choice: the day is the calendar day.
  function homeDefault(o) {
    if (o.resumable) return 'resume';
    return o.trainedToday ? 'read' : 'train';
  }
  // Where each way to train sits on home (user decision): the one Enter
  // starts (homeDefault's, or choosing exercises when none is switched on),
  // a benchmark that is due beside it, and every other way under More, the
  // one swapped out of Enter first. o: whether there are steps, reading, a
  // chapter to go back to and a focus sequence; trainedToday, resumable,
  // benchmarkDue. Returns the ids home draws.
  // On a rest day (o.restDay: steps switched on, none scheduled today) Enter
  // reads, or opens the daily training's settings ('rest'), and no training
  // is offered.
  function homeLayout(o) {
    var choice = homeDefault(o);
    var primary = !o.steps ? 'choose' : o.restDay ? (o.reading ? 'read' : 'rest') : choice === 'read' && !o.reading ? 'train' : choice;
    var swappedOut = primary === 'read' ? (o.restDay ? null : 'again') : o.reading ? 'read' : null;
    var more = [swappedOut, o.chapterStart && 'chapterstart', 'start', !o.benchmarkDue && 'bench', o.target && 'one', o.resumable && !o.restDay && 'restart'];
    return { primary: primary, shown: o.benchmarkDue ? ['bench'] : [], more: more.filter(Boolean) };
  }

  FT.programme = { copy: copy, MIN_MINUTES: MIN_MINUTES, MAX_MINUTES: MAX_MINUTES, homeDefault: homeDefault, homeLayout: homeLayout, DEFAULT: DEFAULT, STEP_TYPES: STEP_TYPES, runner: runner, resume: resume, totalMinutes: totalMinutes, stepsOn: stepsOn, nextDay: nextDay, cleanDays: cleanDays, clean: clean, cleanRun: cleanRun };
})(globalThis.FT);
