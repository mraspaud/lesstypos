// Local-first persistence.
// Raw sessions, with the moments the vocabulary was fixed or released, are
// the source of truth (derived statistics can be rebuilt from them); every
// session carries the schema version. Export/import is validated
// and migrated step by step (migrations[n] upgrades schema n to n+1).
// Sessions are stored and exported compactly (FT.codec, schema 2) and read
// back exactly; plain records and schema-1 exports still load.
// Adapters: IndexedDB in the browser, memory for tests / fallback.
(function (FT) {
  'use strict';
  var FORMAT = 'lesstypos-export';
  var MIGRATIONS = {
    1: function (d) { return d; }, // schema 2 encodes sessions; plain sessions still decode
  };

  function packText(t) {
    return t.bundled ? { id: t.id, title: t.title, bundled: true, pos: t.pos, addedAt: t.addedAt } : t;
  }
  function unpackText(r) {
    if (!r || !r.bundled) return r;
    var whole = FT.books.bundledText();
    return whole && Object.assign(whole, { title: r.title, pos: r.pos, addedAt: r.addedAt });
  }
  function validText(t) {
    return t && typeof t.id === 'string' && typeof t.title === 'string' && Array.isArray(t.words) &&
      t.words.every(function (w) { return typeof w === 'string'; }) &&
      Number.isInteger(t.pos) && t.pos >= 0 && t.pos <= t.words.length && validChapters(t.chapters, t.words.length) &&
      validBreaks(t.breaks, t.words.length);
  }
  function validBreaks(breaks, length) {
    if (breaks === undefined) return true;
    return Array.isArray(breaks) && breaks.every(function (b, i) { return Number.isInteger(b) && b >= 0 && b < length && (i === 0 || b > breaks[i - 1]); });
  }
  function validChapters(chapters, length) {
    if (chapters === undefined) return true;
    return Array.isArray(chapters) && chapters.every(function (c, i) {
      return c && typeof c.title === 'string' && Number.isInteger(c.start) && c.start >= 0 && c.start < length &&
        (i === 0 || c.start > chapters[i - 1].start);
    });
  }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }

  function memoryAdapter() {
    var m = new Map();
    return {
      get: function (k) { return Promise.resolve(clone(m.get(k))); },
      set: function (k, v) { m.set(k, clone(v)); return Promise.resolve(); },
      del: function (k) { m.delete(k); return Promise.resolve(); },
      keys: function () { return Promise.resolve(Array.from(m.keys())); },
      kind: 'memory',
    };
  }

  function idbAdapter(name) {
    var dbp = new Promise(function (res, rej) {
      var req = indexedDB.open(name || 'lesstypos', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
    function tx(mode, fn) {
      return dbp.then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction('kv', mode), s = t.objectStore('kv'), out;
          var r = fn(s);
          if (r) r.onsuccess = function () { out = r.result; };
          t.oncomplete = function () { res(out); };
          t.onerror = t.onabort = function () { rej(t.error || new Error('IndexedDB transaction failed')); };
        });
      });
    }
    return {
      get: function (k) { return tx('readonly', function (s) { return s.get(k); }); },
      set: function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }); },
      del: function (k) { return tx('readwrite', function (s) { return s.delete(k); }); },
      keys: function () { return tx('readonly', function (s) { return s.getAllKeys(); }); },
      kind: 'indexeddb',
    };
  }

  function create(opts) {
    opts = opts || {};
    var db = opts.adapter || memoryAdapter();
    var migrations = Object.assign({}, MIGRATIONS, opts.migrations);

    function load() {
      return Promise.all([db.get('settings'), db.get('profile'), db.get('meta')]).then(function (r) {
        return { settings: r[0] || {}, profile: r[1] || null, meta: r[2] || { schema: FT.SCHEMA } };
      });
    }
    function saveSettings(s) { return db.set('settings', s); }
    function saveProfile(p) { return db.set('profile', p).then(function () { return db.set('meta', { schema: FT.SCHEMA }); }); }
    function saveSession(s) {
      var rec = Object.assign({}, s, { schema: s.schema != null ? s.schema : FT.SCHEMA });
      return db.set('session:' + s.id, FT.codec.encodeSession(rec));
    }
    function keysWith(prefix) {
      return db.keys().then(function (keys) { return keys.filter(function (k) { return String(k).indexOf(prefix) === 0; }); });
    }
    function listPrefix(prefix) {
      return keysWith(prefix).then(function (ks) { return Promise.all(ks.map(function (k) { return db.get(k); })); })
        .then(function (list) { return list.filter(Boolean); });
    }
    function listSessions() {
      return listPrefix('session:').then(function (list) {
        return list.map(FT.codec.decodeSession).sort(function (a, b) { return a.startedAt - b.startedAt; });
      });
    }
    // Fixing or releasing the vocabulary, raw data like the sessions:
    // { at, frontier }, frontier null when released. One per moment.
    function saveVocabularyEvent(e) { return db.set('vocab:' + e.at, { at: e.at, frontier: e.frontier }); }
    function listVocabularyEvents() {
      return listPrefix('vocab:').then(function (list) { return list.sort(function (a, b) { return a.at - b.at; }); });
    }
    function validVocabularyEvent(e) {
      return e && typeof e.at === 'number' && isFinite(e.at) && (e.frontier === null || (typeof e.frontier === 'number' && e.frontier > 0));
    }
    // Stored sizes (JSON length) of the raw sessions and the derived profile.
    function sizes() {
      return Promise.all([listPrefix('session:'), db.get('profile')]).then(function (r) {
        var recs = r[0], profile = r[1];
        return { sessions: recs.length,
          sessionBytes: recs.reduce(function (a, r) { return a + JSON.stringify(r).length; }, 0),
          profileBytes: profile ? JSON.stringify(profile).length : 0 };
      });
    }
    // Re-saves sessions stored before compaction; returns how many. Runs once
    // (the 'compacted' flag); new sessions are always saved compact.
    function compactSessions() {
      return db.get('compacted').then(function (done) { return done ? [] : keysWith('session:'); }).then(function (ks) {
        return Promise.all(ks.map(function (k) {
          return db.get(k).then(function (rec) {
            if (!rec || rec.enc) return 0;
            return db.set(k, FT.codec.encodeSession(rec)).then(function () { return 1; });
          });
        }));
      }).then(function (n) {
        return db.set('compacted', true).then(function () { return n.reduce(function (a, b) { return a + b; }, 0); });
      });
    }
    // Once: reading places saved while prose skipped part of the book are set
    // where the latest prose exercise of each text really ended. Returns how many.
    function repairReadingPlaces() {
      return db.get('placesRepaired').then(function (done) {
        if (done) return 0;
        return Promise.all([listTexts(), listSessions()]).then(function (r) {
          var latest = {};
          r[1].forEach(function (s) {
            if (s.type === 'prose' && s.text && (!latest[s.text.id] || s.startedAt > latest[s.text.id].startedAt)) latest[s.text.id] = s;
          });
          return Promise.all(r[0].map(function (t) {
            var place = latest[t.id] && FT.books.repairedPlace(t, latest[t.id]);
            if (place == null) return 0;
            t.pos = place;
            return saveText(t).then(function () { return 1; });
          }));
        }).then(function (n) {
          return db.set('placesRepaired', true).then(function () { return n.reduce(function (a, b) { return a + b; }, 0); });
        });
      });
    }
    // Once: the chapter openings of texts stored before they were cased
    // (FT.books.casedOpenings). Only the letters' case changes, so places and
    // paragraphs stay; exercises stay as typed. Returns how many texts changed.
    function caseChapterOpenings() {
      return db.get('openingsCased').then(function (done) {
        if (done) return 0;
        return listTexts().then(function (texts) {
          return Promise.all(texts.map(function (t) {
            var words = FT.books.casedOpenings(t);
            if (!words) return 0;
            t.words = words;
            return saveText(t).then(function () { return 1; });
          }));
        }).then(function (n) {
          return db.set('openingsCased', true).then(function () { return n.reduce(function (a, b) { return a + b; }, 0); });
        });
      });
    }
    // Tags typed after a sitting, written to its exercises (an empty list removes them).
    function tagSessions(ids, tags) {
      return Promise.all(ids.map(function (id) {
        return getSession(id).then(function (s) {
          if (!s) return;
          if (tags.length) s.tags = tags.slice(); else delete s.tags;
          return saveSession(s);
        });
      }));
    }
    // The exercise waiting for its effort rating, if any.
    // draft: { raw: the recorded exercise, ui: what the screens need to resume it }
    function saveDraft(d) { return db.set('draft', { raw: FT.codec.encodeSession(d.raw), ui: d.ui }); }
    function getDraft() { return db.get('draft').then(function (d) { return d ? { raw: FT.codec.decodeSession(d.raw), ui: d.ui } : null; }); }
    function getSession(id) { return db.get('session:' + id).then(function (r) { return r ? FT.codec.decodeSession(r) : null; }); }
    function clearDraft() { return db.del('draft'); }
    // Prose texts: { id, title, words: [...], chapters, pos, addedAt }. The
    // book that comes with the app is kept as a reference to it.
    function saveText(t) { return db.set('text:' + t.id, packText(t)); }
    function getText(id) { return db.get('text:' + id).then(unpackText); }
    function deleteText(id) { return db.del('text:' + id); }
    function listTexts() {
      return listPrefix('text:').then(function (l) { return l.map(unpackText).filter(Boolean).sort(function (a, b) { return a.addedAt - b.addedAt; }); });
    }
    function exportAll() {
      return Promise.all([load(), listSessions(), listTexts(), db.get('draft'), listVocabularyEvents()]).then(function (r) {
        var out = { format: FORMAT, schema: FT.SCHEMA, app: FT.version, exportedAt: new Date().toISOString(),
          settings: r[0].settings, profile: r[0].profile, sessions: r[1].map(FT.codec.encodeSession), texts: r[2].map(packText), vocabulary: r[4] };
        if (r[3]) out.draft = r[3];
        return out;
      });
    }
    function migrate(d) {
      var v = d.schema;
      while (v < FT.SCHEMA) {
        if (!migrations[v]) throw new Error('No migration from schema ' + v);
        d = migrations[v](d);
        v++;
        d.schema = v;
      }
      d.sessions.forEach(function (s) { s.schema = FT.SCHEMA; });
      return d;
    }
    function importAll(data, o) {
      var mode = (o && o.mode) || 'replace';
      return Promise.resolve().then(function () {
        if (!data || data.format !== FORMAT || !Array.isArray(data.sessions) || typeof data.schema !== 'number') {
          throw new Error('This file is not a LessTypos export');
        }
        if (data.schema > FT.SCHEMA) throw new Error('This export comes from a newer version (schema ' + data.schema + ')');
        if (!(data.texts || []).every(function (t) { return validText(unpackText(t)); })) throw new Error('This export contains a damaged text; nothing was changed');
        var d = migrate(clone(data));
        if (!d.sessions.every(FT.codec.validSession) || (d.draft && !validDraft(d.draft))) {
          throw new Error('This export contains a damaged exercise; nothing was changed');
        }
        if (!Array.isArray(d.vocabulary || []) || !(d.vocabulary || []).every(validVocabularyEvent)) {
          throw new Error('This export contains a damaged vocabulary setting; nothing was changed');
        }
        var written = mode === 'replace' ? replaceWith(d) : mergeWith(d);
        return written.then(function () { return restoreDraft(d.draft); }).then(repairAfterImport);
      }).then(function () { return data; });
    }
    // Everything saved anew is saved compactly.
    function replaceWith(d) {
      return reset('all').then(function () {
        return Promise.all(d.sessions.map(saveSession).concat((d.texts || []).map(saveText), (d.vocabulary || []).map(saveVocabularyEvent),
          [saveSettings(d.settings || {}), d.profile ? saveProfile(d.profile) : db.del('profile'), db.set('compacted', true)]));
      });
    }
    // Adds sessions, texts and vocabulary events; keeps local settings, the
    // tags of both sides and the furthest reading position of texts present
    // on both sides.
    function mergeWith(d) {
      return Promise.all((d.vocabulary || []).map(saveVocabularyEvent).concat(d.sessions.map(function (s) {
        return getSession(s.id).then(function (mine) {
          var tags = FT.conditions.cleanTags(((mine && mine.tags) || []).concat(s.tags || []));
          if (tags.length) s.tags = tags;
          return saveSession(s);
        });
      }).concat((d.texts || []).map(function (t) {
        return getText(t.id).then(function (mine) {
          if (mine) t.pos = Math.max(mine.pos || 0, t.pos || 0);
          return saveText(t);
        });
      }))));
    }
    function validDraft(draft) { return FT.codec.validSession(draft.raw) && draft.ui && typeof draft.ui === 'object'; }
    // The backup's exercise awaiting its rating, unless one is waiting here.
    function restoreDraft(draft) {
      if (!draft) return null;
      return db.get('draft').then(function (mine) { return mine ? null : db.set('draft', draft); });
    }
    // The backup may come from before places were repaired or openings cased.
    // A repair that fails leaves its flag unset, so the next start-up tries again.
    function repairAfterImport() {
      var tryAgainLater = function () {};
      return Promise.all([db.del('placesRepaired'), db.del('openingsCased')])
        .then(function () { return repairReadingPlaces().catch(tryAgainLater); })
        .then(function () { return caseChapterOpenings().catch(tryAgainLater); });
    }
    function reset(what) {
      return db.keys().then(function (keys) {
        var del = keys.filter(function (k) {
          k = String(k);
          if (what === 'all') return true;
          if (what === 'profile') return k === 'profile';
          if (what === 'sessions') return k.indexOf('session:') === 0 || k.indexOf('vocab:') === 0;
          if (what === 'texts') return k.indexOf('text:') === 0;
          if (what === 'settings') return k === 'settings';
          return false;
        });
        return Promise.all(del.map(function (k) { return db.del(k); }));
      });
    }

    return { load: load, saveSettings: saveSettings, saveProfile: saveProfile, saveSession: saveSession,
      listSessions: listSessions, saveVocabularyEvent: saveVocabularyEvent, listVocabularyEvents: listVocabularyEvents, exportAll: exportAll, saveDraft: saveDraft, getDraft: getDraft, clearDraft: clearDraft, getSession: getSession, compactSessions: compactSessions, sizes: sizes,
      saveText: saveText, getText: getText, repairReadingPlaces: repairReadingPlaces, caseChapterOpenings: caseChapterOpenings, tagSessions: tagSessions, deleteText: deleteText, listTexts: listTexts, importAll: importAll, reset: reset, kind: db.kind };
  }

  FT.store = { create: create, memoryAdapter: memoryAdapter, idbAdapter: idbAdapter, FORMAT: FORMAT, migrations: MIGRATIONS };
})(globalThis.FT);
