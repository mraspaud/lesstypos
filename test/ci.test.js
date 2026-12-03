'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ROOT } = require('./helpers/load');

// GitHub Pages serves the main branch as it is; a workflow only runs the unit tests.

test('the workflow runs the unit tests and deploys nothing', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'tests.yml'), 'utf8');
  assert.match(workflow, /run: node --test "test\/\*\.test\.js"/);
  assert.doesNotMatch(workflow, /pages|deploy/i);
});

test('every local file index.html loads is tracked in git, so the site has it', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const loaded = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  const tracked = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
  assert.deepEqual(loaded.filter((file) => !tracked.has(file)), []);
});
