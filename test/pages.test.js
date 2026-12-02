'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ROOT } = require('./helpers/load');

// Functionality: the GitHub Pages site (.github/workflows/pages.yml) serves
// only the app's files, and all of them, once the unit tests pass.

const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
const copied = workflow.match(/cp -r (.+) _site\//)[1].split(/\s+/);
const localFilesLoaded = () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  return [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
};

test('the Pages site is index.html, its styles, scripts and data, and the licence', () => {
  assert.deepEqual(copied.slice().sort(), ['LICENSE', 'css', 'data', 'index.html', 'js']);
});

test('the Pages site holds every local file index.html loads', () => {
  const inSite = (file) => copied.some((entry) => file === entry || file.startsWith(entry + '/'));
  assert.deepEqual(localFilesLoaded().filter((file) => !inSite(file)), []);
});

test('every local file index.html loads is tracked in git, so the checkout has it', () => {
  const tracked = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
  assert.deepEqual(localFilesLoaded().filter((file) => !tracked.has(file)), []);
});

test('the site deploys only after the unit tests pass', () => {
  assert.match(workflow, /run: node --test "test\/\*\.test\.js"/);
  assert.match(workflow, /needs: test/);
});
