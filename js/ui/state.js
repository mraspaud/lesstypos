// Shared UI state: the app object, its settings applied to the page, the
// trainer built from them, and saving. The views live in js/ui/*.js and
// register on FT.ui.
(function (FT) {
  'use strict';
  // The effort scale: [value, name, description]. Rated once, for the whole
  // exercise afterwards, as in session RPE (Foster et al. 2001, J Strength
  // Cond Res 15(1):109–115). The wording is a design choice: effort only, no
  // attention words, since attention comes and goes. The values kept their
  // order when the wording changed (23 Dec 2026), so ratings stay comparable.
  var EFFORT = [
    [1, 'Easy', 'Typing ran by itself'],
    [2, 'Comfortable', 'Steady, nothing to push'],
    [3, 'Some effort', 'Had to work at it now and then'],
    [4, 'Hard work', 'Working at it most of the time'],
    [5, 'All-out', 'As hard as I could push'],
  ];

  // The author's GitHub Sponsors page, linked quietly from Settings and the
  // end of the daily training only (user decision).
  var SPONSOR_URL = 'https://github.com/sponsors/mraspaud';
  function sponsorLink(text) { return FT.html.externalLink(SPONSOR_URL, text, { className: 'sponsor' }); }

  var app = { store: null, settings: null, trainer: null, storageOk: true, notice: null, layout: null, current: 'home' };
  // Shorter rounds and trials for the end-to-end tests; 0 keeps the real length.
  var testing = { burstRoundMs: 0, burstRestMs: 0, benchmarkMinutes: 0 };

  function macros() {
    var m = (app.settings.macros || []).slice();
    if (app.layout) app.layout.macros.forEach(function (x) { if (m.indexOf(x) < 0) m.push(x); });
    return m;
  }
  function equivalence() { return FT.text.equivalence({ accents: app.settings.accents }); }
  // How typing is analysed live: the multi-letter keys and the accent setting.
  function analysisOptions() { return { macros: macros(), equivalence: equivalence() }; }
  function applySettings() {
    var s = app.settings;
    document.documentElement.style.setProperty('--type-size', s.fontSize + 'rem');
    FT.theme.choose(s.theme);
    app.layout = null;
    if (s.layoutText && s.layoutText.trim()) { try { app.layout = FT.layout.parse(s.layoutText); } catch (e) { app.layout = null; } }
    if (app.trainerSettings) app.trainerSettings.macros = macros();
    if (app.trainerSettings) app.trainerSettings.accents = s.accents !== false;
  }
  function programmeDef() { return app.settings.programme || FT.programme.DEFAULT; }
  function today() { return FT.days.number(Date.now()); }
  // The daily training as today's run takes it: lighter when that was accepted for today.
  function lighterToday() { return app.settings.lighterDay === today(); }
  function todaysProgramme() { return lighterToday() ? FT.suggestions.lighter(programmeDef()) : programmeDef(); }
  // What the training stands on now: the trainer's targets, word targets
  // and contrast pairs, a lighter day, and whether today's run can be resumed.
  function trainingState() {
    return { targets: app.trainer.targets(), wordTargets: app.trainer.wordTargets(), contrastPairs: app.trainer.contrastPairs(), lighterDay: app.settings.lighterDay,
      resumable: !!FT.programme.resume(app.settings.programmeRun, today()) };
  }
  // What today's run works on first now (FT.focus.today), or null.
  function todaysFocus(state) {
    var steps = FT.programme.stepsOn(todaysProgramme(), today()).map(function (st) { return st.type; });
    return FT.focus.today(Object.assign({ steps: steps }, state || trainingState()));
  }
  // What the suggestions for the daily training are computed from (FT.suggestions.all).
  function suggestionInputs(state) { return { history: app.trainer.history(), state: state || trainingState(), def: programmeDef(), today: today() }; }
  // The suggestions not accepted or dismissed on the evidence they stand on.
  function pendingSuggestions(state) {
    return FT.suggestions.pending(FT.suggestions.all(suggestionInputs(state)), app.settings.handledSuggestions);
  }
  function saveSettings() {
    applySettings();
    return app.store.saveSettings(app.settings).catch(storageError);
  }
  // Today's daily training (app.run), kept in the settings so it can be resumed.
  function saveRun() { app.settings.programmeRun = app.run ? app.run.toJSON() : null; return saveSettings(); }
  function saveProfile() { return app.store.saveProfile(app.trainer.profile()).catch(storageError); }
  function storageError(e) {
    app.notice = 'Your progress could not be saved (' + (e && e.message || e) + '). Export your data from Settings: Data to keep it.';
    FT.ui.renderNotice();
  }

  // raw: { sessions, vocabulary } as stored, rebuilt from without a profile;
  // previous: the stored profile, whose fixed vocabulary survives a rebuild
  // of exercises stored before vocabulary events.
  function makeTrainer(profile, raw, previous) {
    app.trainerSettings = { macros: macros(), accents: app.settings.accents !== false };
    var opts = { settings: app.trainerSettings, seed: (Date.now() % 1e6) + 1 };
    if (profile) return FT.trainer.create(Object.assign({ profile: profile }, opts));
    if (raw && raw.sessions.length) return FT.trainer.rebuild(raw.sessions, Object.assign({ previous: previous, vocabularyEvents: raw.vocabulary }, opts));
    return FT.trainer.create(opts);
  }
  // The raw data the statistics are rebuilt from.
  function listRaw() {
    return Promise.all([app.store.listSessions(), app.store.listVocabularyEvents()]).then(function (r) { return { sessions: r[0], vocabulary: r[1] }; });
  }
  // Fixes the vocabulary (frontier) or releases it (null), and stores it as raw data.
  function setVocabulary(frontier) {
    var event = app.trainer.setVocabulary(frontier, Date.now());
    return event ? app.store.saveVocabularyEvent(event).then(saveProfile).catch(storageError) : Promise.resolve();
  }
  // Settings and statistics as stored now (after an import, a reset or a
  // rebuild); rebuild: from the raw exercises even if the stored statistics are current.
  function reloadFromStore(rebuild) {
    return app.store.load().then(function (d) {
      app.settings = FT.settings.clean(d.settings);
      applySettings();
      return listRaw().then(function (raw) {
        var stale = !d.profile || FT.trainer.needsRebuild(d.profile); // e.g. a backup from an older version
        app.trainer = makeTrainer(rebuild || stale ? null : d.profile, raw, d.profile);
        return saveProfile();
      });
    });
  }

  FT.ui = { app: app, EFFORT: EFFORT, sponsorLink: sponsorLink, testing: testing, macros: macros, equivalence: equivalence, analysisOptions: analysisOptions, applySettings: applySettings,
    programmeDef: programmeDef, lighterToday: lighterToday, todaysProgramme: todaysProgramme, today: today, trainingState: trainingState, todaysFocus: todaysFocus, suggestionInputs: suggestionInputs, pendingSuggestions: pendingSuggestions, saveSettings: saveSettings, saveRun: saveRun, saveProfile: saveProfile, storageError: storageError,
    makeTrainer: makeTrainer, listRaw: listRaw, setVocabulary: setVocabulary, reloadFromStore: reloadFromStore };
})(globalThis.FT);
