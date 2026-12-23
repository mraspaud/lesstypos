'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers/load');

// Guard for refactoring: rebuilding the profile from a fixed set of raw
// exercises (tools/make_golden.js) gives exactly the stored snapshot (its
// SHA-256 and a readable summary). Update it only for a deliberate change of
// meaning, with a MODEL_VERSION bump:
//   UPDATE_GOLDEN=1 node --test test/golden.test.js
// On a mismatch the actual profile is written to fixtures/golden-profile.actual.json.
const FT = load();
const dir = path.join(__dirname, 'fixtures');
const raws = JSON.parse(fs.readFileSync(path.join(dir, 'golden-raws.json'), 'utf8')).map(FT.codec.decodeSession);
const snapshotFile = path.join(dir, 'golden-profile.sha256.json');
let rebuilt;
const goldenProfile = () => rebuilt || (rebuilt = FT.trainer.rebuild(raws, { settings: { macros: ['th'], accents: true } }).profile());
const stagesOf = (profile) => Object.values(profile.model.state.contexts).map((c) => c.stage).filter(Boolean);
const wordStagesOf = (profile) => Object.values(profile.words.words).map((w) => w.g).filter(Boolean);
const countByName = (stages) => stages.reduce((counts, s) => Object.assign(counts, { [s.name]: (counts[s.name] || 0) + 1 }), {});

function snapshot(profile) {
  const json = JSON.stringify(profile);
  return {
    sha256: crypto.createHash('sha256').update(json).digest('hex'),
    modelVersion: profile.modelVersion,
    exercises: profile.history.length,
    sequences: Object.keys(profile.model.state.contexts).length,
    frontier: profile.difficulty.frontier,
    burstTarget: profile.bursts.target,
    stages: countByName(stagesOf(profile)),
    words: Object.keys(profile.words.words).length,
    wordStages: countByName(wordStagesOf(profile)),
  };
}

test('rebuilding the golden exercises gives exactly the stored profile', () => {
  const profile = goldenProfile(), actual = snapshot(profile);
  if (process.env.UPDATE_GOLDEN) fs.writeFileSync(snapshotFile, JSON.stringify(actual, null, 2) + '\n');
  const expected = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
  if (actual.sha256 !== expected.sha256) fs.writeFileSync(path.join(dir, 'golden-profile.actual.json'), JSON.stringify(profile, null, 1));
  assert.deepEqual(actual, expected);
});

// The golden exercises cover consolidation too (tools/make_golden.js slips
// on er in the first runs, then types it cleanly).
test('the golden exercises leave a sequence consolidating after a passed check', () => {
  assert.ok(stagesOf(goldenProfile()).some((s) => s.name === 'consolidating' && s.interval > 1 && s.firstPassed != null), JSON.stringify(stagesOf(goldenProfile())));
});
