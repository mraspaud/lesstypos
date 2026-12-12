'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./helpers/load');

// Functionality: local persistence. Raw sessions are the source of truth and
// carry a schema version; export/import is validated and migrated, so history
// is never dropped; resets can be selective.

const FT = load();
const mk = (opts) => FT.store.create(Object.assign({ adapter: FT.store.memoryAdapter() }, opts));

test('settings, profile and sessions persist through the adapter', async () => {
  const adapter = FT.store.memoryAdapter();
  const s = FT.store.create({ adapter });
  await s.saveSettings({ macros: ['th'] });
  await s.saveProfile({ frontier: 300 });
  await s.saveSession({ id: 's1', startedAt: 1, type: 'relaxed', words: [] });
  const s2 = FT.store.create({ adapter });
  const d = await s2.load();
  assert.deepEqual(plain(d.settings.macros), ['th']);
  assert.equal(d.profile.frontier, 300);
  const sessions = await s2.listSessions();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].schema, FT.SCHEMA);
});

test('export then import into an empty store restores everything', async () => {
  const a = mk();
  await a.saveSettings({ x: 1 });
  await a.saveProfile({ frontier: 250 });
  await a.saveSession({ id: 's1', startedAt: 1, type: 'relaxed', words: [{ target: 'a', stream: [] }] });
  const dump = JSON.parse(JSON.stringify(await a.exportAll()));
  assert.equal(dump.format, 'lesstypos-export');
  const b = mk();
  await b.importAll(dump);
  const d = await b.load();
  assert.equal(d.settings.x, 1);
  assert.equal(d.profile.frontier, 250);
  assert.equal((await b.listSessions())[0].words[0].target, 'a');
});

test('invalid or future-version imports are rejected without changing data', async () => {
  const s = mk();
  await s.saveSettings({ keep: true });
  await assert.rejects(s.importAll({ hello: 1 }), /not a LessTypos export/);
  await assert.rejects(s.importAll({ format: 'lesstypos-export', schema: FT.SCHEMA + 1, sessions: [] }), /newer/);
  assert.equal((await s.load()).settings.keep, true);
});

test('older exports are migrated step by step', async () => {
  const migrations = { 0: (d) => { d.sessions.forEach((x) => { x.words = x.items; delete x.items; }); return d; } };
  const s = mk({ migrations });
  await s.importAll({ format: 'lesstypos-export', schema: 0, settings: {}, profile: null,
    sessions: [{ id: 'old', startedAt: 1, type: 'relaxed', schema: 0, items: [{ target: 'x', stream: [] }] }] });
  const ses = await s.listSessions();
  assert.equal(ses[0].words[0].target, 'x');
  assert.equal(ses[0].schema, FT.SCHEMA);
});

test('import merges sessions by id rather than duplicating', async () => {
  const s = mk();
  await s.saveSession({ id: 's1', startedAt: 1, type: 'relaxed', words: [] });
  const dump = await s.exportAll();
  await s.importAll(JSON.parse(JSON.stringify(dump)), { mode: 'merge' });
  assert.equal((await s.listSessions()).length, 1);
});

test('selective reset keeps raw sessions when only derived statistics are reset', async () => {
  const s = mk();
  await s.saveProfile({ frontier: 300 });
  await s.saveSession({ id: 's1', startedAt: 1, type: 'relaxed', words: [] });
  await s.reset('profile');
  assert.equal((await s.load()).profile, null);
  assert.equal((await s.listSessions()).length, 1);
  await s.reset('all');
  assert.equal((await s.listSessions()).length, 0);
});

test('storage failures surface as errors the UI can report', async () => {
  const broken = { get: async () => { throw new Error('quota'); }, set: async () => { throw new Error('quota'); }, del: async () => {}, keys: async () => [] };
  const s = FT.store.create({ adapter: broken });
  await assert.rejects(s.saveSettings({}), /quota/);
});

test('prose texts are stored, updated, listed, exported and imported', async () => {
  const s = mk();
  await s.saveText({ id: 't1', title: 'Moby-Dick', words: ['Call', 'me', 'Ishmael.'], pos: 0, addedAt: 1 });
  await s.saveText({ id: 't2', title: 'Emma', words: ['Emma', 'Woodhouse'], pos: 0, addedAt: 2 });
  const t = (await s.listTexts()).find((x) => x.id === 't1');
  t.pos = 2;
  await s.saveText(t);
  assert.equal((await s.getText('t1')).pos, 2);
  await s.deleteText('t2');
  assert.deepEqual(plain((await s.listTexts()).map((x) => x.id)), ['t1']);
  const dump = JSON.parse(JSON.stringify(await s.exportAll()));
  assert.equal(dump.texts.length, 1);
  const b = mk();
  await b.importAll(dump);
  assert.equal((await b.getText('t1')).pos, 2);
  await b.reset('profile');
  assert.equal((await b.listTexts()).length, 1);
});

test('merging an import keeps local settings and the furthest reading position', async () => {
  const s = mk();
  await s.saveSettings({ layoutText: 'mine', currentText: 't1' });
  await s.saveText({ id: 't1', title: 'Book', words: ['a', 'b', 'c', 'd'], pos: 3, addedAt: 1 });
  const other = { format: 'lesstypos-export', schema: FT.SCHEMA, settings: { layoutText: '' }, profile: null,
    sessions: [{ id: 's9', startedAt: 9, type: 'relaxed', words: [] }],
    texts: [{ id: 't1', title: 'Book', words: ['a', 'b', 'c', 'd'], pos: 1, addedAt: 1 }, { id: 't2', title: 'New', words: ['x'], pos: 0, addedAt: 2 }] };
  await s.importAll(other, { mode: 'merge' });
  const d = await s.load();
  assert.equal(d.settings.layoutText, 'mine');
  assert.equal((await s.getText('t1')).pos, 3);
  assert.ok(await s.getText('t2'));
  assert.equal((await s.listSessions()).length, 1);
});

test('imported texts without words are rejected', async () => {
  const s = mk();
  await assert.rejects(s.importAll({ format: 'lesstypos-export', schema: FT.SCHEMA, sessions: [], texts: [{ id: 'bad', title: 'x' }] }), /text/i);
});

// Functionality: sessions are stored and exported compactly (FT.codec) and
// read back exactly; older plain records and schema-1 exports still load.
const typedSession = (id, startedAt = 1) => ({
  id, startedAt, type: 'relaxed', words: [{ target: 'ab', stream: [{ k: 'c', ch: 'a', t: 10.5, g: 0 }, { k: 'c', ch: 'b', t: 120.25, g: 1 }], meta: null }],
  keys: [{ k: 'd', c: 'KeyA', t: 10 }, { k: 'u', c: 'KeyA', t: 80.5 }],
});

test('sessions are stored encoded and listed as they were saved', async () => {
  const adapter = FT.store.memoryAdapter();
  const s = FT.store.create({ adapter });
  await s.saveSession(typedSession('s1'));
  const rec = await adapter.get('session:s1');
  assert.equal(rec.enc, 1);
  const [back] = await s.listSessions();
  assert.equal(back.enc, undefined);
  assert.deepEqual(plain(back.words), plain(typedSession('s1').words));
  assert.deepEqual(plain(back.keys), plain(typedSession('s1').keys));
});

test('backups carry encoded sessions and import back exactly, replacing or merging', async () => {
  const a = mk();
  await a.saveSession(typedSession('s1'));
  const dump = JSON.parse(JSON.stringify(await a.exportAll()));
  assert.equal(dump.schema, FT.SCHEMA);
  assert.equal(dump.sessions[0].enc, 1);
  for (const mode of ['replace', 'merge']) {
    const b = mk();
    await b.saveSession(typedSession('s0', 0));
    await b.importAll(dump, { mode });
    const list = await b.listSessions();
    const s1 = list.find((x) => x.id === 's1');
    assert.deepEqual(plain(s1.words), plain(typedSession('s1').words));
    assert.equal(list.length, mode === 'merge' ? 2 : 1);
  }
});

test('a backup from before compaction (schema 1, plain sessions) imports', async () => {
  const b = mk();
  await b.importAll({ format: 'lesstypos-export', schema: 1, settings: {}, profile: null, sessions: [typedSession('old')] });
  const [s] = await b.listSessions();
  assert.deepEqual(plain(s.keys), plain(typedSession('old').keys));
});

test('compacting converts sessions stored plain and leaves encoded ones alone', async () => {
  const adapter = FT.store.memoryAdapter();
  await adapter.set('session:old', Object.assign(typedSession('old'), { schema: 1 }));
  const s = FT.store.create({ adapter });
  await s.saveSession(typedSession('new', 2));
  const before = await adapter.get('session:new');
  assert.equal(await s.compactSessions(), 1);
  assert.equal((await adapter.get('session:old')).enc, 1);
  assert.deepEqual(plain(await adapter.get('session:new')), plain(before));
  const list = await s.listSessions();
  assert.deepEqual(plain(list.find((x) => x.id === 'old').words), plain(typedSession('old').words));
});

test('the store reports how much its sessions and statistics take', async () => {
  const s = mk();
  await s.saveSession(typedSession('a'));
  await s.saveSession(typedSession('b', 2));
  await s.saveProfile({ frontier: 300 });
  const z = await s.sizes();
  assert.equal(z.sessions, 2);
  assert.ok(z.sessionBytes > 100);
  assert.equal(z.profileBytes, JSON.stringify({ frontier: 300 }).length);
});

test('a backup with a damaged compact exercise is refused before anything is replaced', async () => {
  const a = mk();
  await a.saveSession(typedSession('s1'));
  const dump = JSON.parse(JSON.stringify(await a.exportAll()));
  dump.sessions[0].words[0].t.pop();
  const b = mk();
  await b.saveSession(typedSession('keep'));
  await assert.rejects(b.importAll(dump), /damaged/);
  assert.equal((await b.listSessions())[0].id, 'keep');
});

test('compacting runs once: later starts do not read every exercise again', async () => {
  const adapter = FT.store.memoryAdapter();
  await adapter.set('session:old', Object.assign(typedSession('old'), { schema: 1 }));
  const s = FT.store.create({ adapter });
  assert.equal(await s.compactSessions(), 1);
  let reads = 0;
  const get = adapter.get;
  adapter.get = (k) => { if (String(k).startsWith('session:')) reads++; return get(k); };
  assert.equal(await FT.store.create({ adapter }).compactSessions(), 0);
  assert.equal(reads, 0);
});

test('a backup with a damaged plain exercise is refused before anything is replaced', async () => {
  const b = mk();
  await b.saveSession(typedSession('keep'));
  for (const bad of [{ id: 'b', words: [{ target: 'x', stream: 'garbage' }] }, { id: 'c', words: 'nope' },
    { id: 'd', words: [{ target: 1, stream: [] }] }, { id: 'e', words: [{ target: 'a', stream: [{ k: 'c', ch: 'a' }] }] },
    { id: 'f', words: [], keys: 'x' }]) {
    await assert.rejects(b.importAll({ format: 'lesstypos-export', schema: 1, settings: {}, profile: null, sessions: [bad] }), /damaged/);
  }
  assert.equal((await b.listSessions())[0].id, 'keep');
});

// Functionality: an exercise waiting for its effort rating is kept as a draft,
// so a reload or a closed tab cannot lose it.
test('an exercise awaiting its rating is kept as a draft until cleared, stored compactly', async () => {
  const adapter = FT.store.memoryAdapter();
  const s = FT.store.create({ adapter });
  assert.equal(await s.getDraft(), null);
  const draft = { raw: typedSession('d'), ui: { programme: true, run: 'r1', minutes: 1, textId: null } };
  await s.saveDraft(draft);
  assert.equal((await adapter.get('draft')).raw.enc, 1);
  assert.deepEqual(plain(await FT.store.create({ adapter }).getDraft()), plain(draft));
  await s.clearDraft();
  assert.equal(await s.getDraft(), null);
});

test('a stored exercise can be looked up by its identity', async () => {
  const s = mk();
  await s.saveSession(typedSession('here'));
  assert.equal((await s.getSession('here')).id, 'here');
  assert.equal(await s.getSession('missing'), null);
});

test('a backup whose texts are malformed is refused before anything is replaced', async () => {
  const b = mk();
  await b.saveSession(typedSession('keep'));
  const base = { format: 'lesstypos-export', schema: 1, settings: {}, profile: null, sessions: [] };
  for (const t of [{ id: 't', title: 'x', words: ['a', 7], pos: 0 }, { id: 't', title: 'x', words: ['a'], pos: '<img>' },
    { id: 't', title: 'x', words: ['a', 'b'], pos: 5 }, { id: 't', title: 3, words: ['a'], pos: 0 }]) {
    await assert.rejects(b.importAll(Object.assign({}, base, { texts: [t] })), /text/);
  }
  assert.equal((await b.listSessions())[0].id, 'keep');
});

test('a backup text may carry its chapters, which must start within it in order', async () => {
  const base = { format: 'lesstypos-export', schema: 1, settings: {}, profile: null, sessions: [] };
  const text = (chapters) => ({ id: 't', title: 'Book', words: ['a', 'b', 'c', 'd'], pos: 0, chapters });
  await mk().importAll(Object.assign({}, base, { texts: [text([{ title: 'I', start: 0 }, { title: 'II', start: 2 }])] }));
  for (const bad of [[{ title: 'I', start: 9 }], [{ title: 'I', start: 2 }, { title: 'II', start: 1 }], [{ title: 3, start: 0 }], 'x']) {
    await assert.rejects(mk().importAll(Object.assign({}, base, { texts: [text(bad)] })), /text/);
  }
});

test('a backup text may carry its paragraph ends, which must lie within it in order', async () => {
  const base = { format: 'lesstypos-export', schema: 1, settings: {}, profile: null, sessions: [] };
  const text = (breaks) => ({ id: 't', title: 'Book', words: ['a', 'b', 'c', 'd'], pos: 0, breaks });
  await mk().importAll(Object.assign({}, base, { texts: [text([0, 2])] }));
  for (const bad of [[4], [2, 1], [1.5], 'x']) {
    await assert.rejects(mk().importAll(Object.assign({}, base, { texts: [text(bad)] })), /text/);
  }
});

// Functionality: the book that comes with the app is stored and backed up as
// a reference, its words taken from the app.
test('the bundled book is stored as a reference and read back whole', async () => {
  const adapter = FT.store.memoryAdapter(), s = mk({ adapter });
  const alice = FT.books.bundledText();
  await s.saveText(Object.assign({}, alice, { pos: 120 }));
  const raw = await adapter.get('text:' + alice.id);
  assert.equal(raw.words, undefined);
  assert.ok(raw.bundled);
  const back = await s.getText(alice.id);
  assert.equal(back.words.length, alice.words.length);
  assert.equal(back.chapters.length, 12);
  assert.equal(back.pos, 120);
});

test('a backup carries the bundled book as a reference, and import restores it whole', async () => {
  const s = mk();
  await s.saveText(Object.assign({}, FT.books.bundledText(), { pos: 7 }));
  const dump = JSON.parse(JSON.stringify(await s.exportAll()));
  assert.equal(dump.texts[0].words, undefined);
  const b = mk();
  await b.importAll(dump);
  const back = await b.getText(FT.books.BUNDLED_ID);
  assert.equal(back.pos, 7);
  assert.ok(back.words.length > 25000);
});

// Functionality: places saved while prose skipped part of the book are
// repaired once, from the latest prose exercise of each text.
// A book whose place (321) was saved after prose skipped from word 165 to
// 445: the exercise really ended at 601.
async function placeSavedAfterSkip(s) {
  const words = Array.from({ length: 700 }, (_, i) => 'w' + i);
  await s.saveText({ id: 'b', title: 'Book', words, pos: 321, addedAt: 1 });
  const typed = [...Array.from({ length: 120 }, (_, k) => 45 + k), ...Array.from({ length: 156 }, (_, k) => 445 + k)];
  await s.saveSession({ id: 'p1', type: 'prose', startedAt: 5, text: { id: 'b', from: 45, to: 321 },
    words: typed.map((i) => ({ target: words[i], stream: [{ k: 'c', ch: words[i], t: i }] })) });
}

test('a reading place saved after a skip is repaired once at start-up', async () => {
  const s = mk();
  await placeSavedAfterSkip(s);
  assert.equal(await s.repairReadingPlaces(), 1);
  assert.equal((await s.getText('b')).pos, 601);
  const t = await s.getText('b'); t.pos = 45; await s.saveText(t);   // later choices are the user's
  assert.equal(await s.repairReadingPlaces(), 0);
  assert.equal((await s.getText('b')).pos, 45);
});

// Functionality: texts stored before chapter openings were cased are cased
// once at start-up; only the letters' case changes, and exercises stay as typed.
const capitalsText = (id = 'caps') => ({ id, title: 'Caps', words: 'IT WAS THE best of times. NASA said so. CHRISTMAS WON’T be'.split(' '),
  breaks: [5, 8], chapters: [{ title: 'One', start: 0 }, { title: 'Two', start: 9 }], pos: 4, addedAt: 1 });
const CASED = 'It was the best of times. NASA said so. Christmas won’t be';
const proseTyped = { id: 'p1', type: 'prose', startedAt: 5, text: { id: 'caps', from: 0, to: 2 },
  words: ['IT', 'WAS'].map((w) => ({ target: w, stream: [{ k: 'c', ch: w, t: 1 }] })) };

test('the chapter openings of stored texts are cased once at start-up; places, paragraphs and exercises stay', async () => {
  const adapter = FT.store.memoryAdapter(), s = FT.store.create({ adapter });
  await s.saveText(capitalsText());
  await s.saveSession(proseTyped);
  const typedBefore = plain(await s.getSession('p1'));
  assert.equal(await s.caseChapterOpenings(), 1);
  const t = await s.getText('caps');
  assert.equal(t.words.join(' '), CASED);
  assert.deepEqual(plain([t.breaks, t.chapters, t.pos]), plain([capitalsText().breaks, capitalsText().chapters, 4]));
  assert.deepEqual(plain(await s.getSession('p1')), typedBefore);
  assert.equal(await adapter.get('openingsCased'), true);
  await s.saveText(capitalsText('later'));
  assert.equal(await s.caseChapterOpenings(), 0);
  assert.equal((await s.getText('later')).words[0], 'IT');
});

test('an import cases the chapter openings of the backup’s texts, replacing or merging', async () => {
  const old = mk();
  await old.saveText(capitalsText());
  const dump = JSON.parse(JSON.stringify(await old.exportAll()));
  for (const mode of ['replace', 'merge']) {
    const adapter = FT.store.memoryAdapter(), s = FT.store.create({ adapter });
    await s.caseChapterOpenings();   // done here once already
    await s.importAll(dump, { mode });
    assert.equal((await s.getText('caps')).words.join(' '), CASED, mode);
    assert.equal(await adapter.get('openingsCased'), true, mode);
  }
});

test('a repair that fails after an import does not fail the import, and is tried again at the next start-up', async () => {
  const old = mk();
  await old.saveText(capitalsText());
  const dump = JSON.parse(JSON.stringify(await old.exportAll()));
  const adapter = FT.store.memoryAdapter(), s = FT.store.create({ adapter });
  const casedOpenings = FT.books.casedOpenings;
  FT.books.casedOpenings = () => { throw new Error('repair failed'); };
  try {
    await s.importAll(dump);
  } finally {
    FT.books.casedOpenings = casedOpenings;
  }
  assert.equal(await adapter.get('openingsCased'), undefined);
  assert.equal(await s.caseChapterOpenings(), 1);
});

test('an import of a backup whose texts were cased after their exercises were typed leaves the places where they are', async () => {
  const old = mk(), text = capitalsText();
  text.words = CASED.split(' ').concat('and he shouted IT WAS the end'.split(' '));   // cased, and shouted later in capitals
  text.pos = 2;
  await old.saveText(text);
  await old.saveSession(proseTyped);   // typed IT WAS before the opening was cased
  const s = mk();
  await s.importAll(JSON.parse(JSON.stringify(await old.exportAll())));
  assert.equal((await s.getText('caps')).pos, 2);
});

test('tags typed after a sitting are written to its exercises', async () => {
  const s = mk();
  await s.saveSession(typedSession('a', 1));
  await s.saveSession(typedSession('b', 2));
  await s.tagSessions(['a'], ['home', 'tired']);
  assert.deepEqual(plain((await s.getSession('a')).tags), ['home', 'tired']);
  assert.equal((await s.getSession('b')).tags, undefined);
});

// Functionality: an import, replacing or merging, leaves the store as a
// start-up would: places saved after a skip repaired, the one-off upgrades
// recorded, the exercise awaiting its rating kept, and no tag lost.
test('an import repairs the reading places of the backup, replacing or merging', async () => {
  const old = mk();
  await placeSavedAfterSkip(old);
  const dump = JSON.parse(JSON.stringify(await old.exportAll()));
  for (const mode of ['replace', 'merge']) {
    const adapter = FT.store.memoryAdapter(), s = FT.store.create({ adapter });
    await s.repairReadingPlaces();   // done here once already
    await s.importAll(dump, { mode });
    assert.equal((await s.getText('b')).pos, 601, mode);
    assert.equal(await adapter.get('placesRepaired'), true, mode);
  }
});

test('a replacing import keeps the record that sessions are stored compactly', async () => {
  const adapter = FT.store.memoryAdapter(), s = FT.store.create({ adapter });
  await s.compactSessions();
  await s.importAll(JSON.parse(JSON.stringify(await mk().exportAll())));
  assert.equal(await adapter.get('compacted'), true);
});

test('a backup carries the exercise awaiting its rating; import restores it unless one is waiting here', async () => {
  const a = mk();
  const draft = { raw: typedSession('d'), ui: { programme: false, run: null, minutes: 1, pinned: null, textId: null } };
  await a.saveDraft(draft);
  const dump = JSON.parse(JSON.stringify(await a.exportAll()));
  const b = mk();
  await b.importAll(dump, { mode: 'merge' });
  assert.deepEqual(plain(await b.getDraft()), plain(draft));
  const c = mk(), mine = { raw: typedSession('mine'), ui: draft.ui };
  await c.saveDraft(mine);
  await c.importAll(dump, { mode: 'merge' });
  assert.equal((await c.getDraft()).raw.id, 'mine');
});

test('merging a session stored on both sides keeps the tags of both', async () => {
  const s = mk();
  await s.saveSession(Object.assign(typedSession('a'), { tags: ['home', 'tired'] }));
  const backup = { format: 'lesstypos-export', schema: FT.SCHEMA, settings: {}, profile: null,
    sessions: [Object.assign(typedSession('a'), { tags: ['tired', 'wrist-rest'] })] };
  await s.importAll(backup, { mode: 'merge' });
  assert.deepEqual(plain((await s.getSession('a')).tags), ['home', 'tired', 'wrist-rest']);
});

// Functionality: fixing or releasing the vocabulary is raw data like the
// exercises ({ at, frontier }, frontier null when released): stored, listed
// in time order, exported, imported and reset with them.
const fixedAt = (at, frontier) => ({ at, frontier });
test('vocabulary events are stored and listed in time order', async () => {
  const s = mk();
  await s.saveVocabularyEvent(fixedAt(20, null));
  await s.saveVocabularyEvent(fixedAt(10, 800));
  assert.deepEqual(plain(await s.listVocabularyEvents()), [fixedAt(10, 800), fixedAt(20, null)]);
});

test('vocabulary events are exported and imported, by replacing or merging, without duplicates', async () => {
  const a = mk();
  await a.saveVocabularyEvent(fixedAt(10, 800));
  const dump = JSON.parse(JSON.stringify(await a.exportAll()));
  assert.deepEqual(dump.vocabulary, [fixedAt(10, 800)]);
  const b = mk();
  await b.importAll(dump);
  await b.saveVocabularyEvent(fixedAt(20, null));
  await b.importAll(dump, { mode: 'merge' });
  assert.deepEqual(plain(await b.listVocabularyEvents()), [fixedAt(10, 800), fixedAt(20, null)]);
});

test('an import with a damaged vocabulary event is rejected without changing data', async () => {
  const s = mk();
  await s.saveVocabularyEvent(fixedAt(10, 800));
  const damaged = { format: 'lesstypos-export', schema: FT.SCHEMA, settings: {}, profile: null, sessions: [], vocabulary: [{ at: 'soon', frontier: 800 }] };
  await assert.rejects(s.importAll(damaged), /damaged/);
  assert.deepEqual(plain(await s.listVocabularyEvents()), [fixedAt(10, 800)]);
});

test('resetting the raw exercises removes the vocabulary events too; resetting the statistics keeps them', async () => {
  const s = mk();
  await s.saveVocabularyEvent(fixedAt(10, 800));
  await s.reset('profile');
  assert.equal((await s.listVocabularyEvents()).length, 1);
  await s.reset('sessions');
  assert.equal((await s.listVocabularyEvents()).length, 0);
});
