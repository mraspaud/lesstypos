'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers/load');

// Functionality: the GitHub Pages site (.github/workflows/pages.yml) serves
// only the app's files, and all of them.

const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
const copied = workflow.match(/cp -r (.+) _site\//)[1].split(/\s+/);
const localFilesLoaded = () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  return [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
};

test('the Pages site holds every local file index.html loads', () => {
  const inSite = (file) => copied.some((entry) => file === entry || file.startsWith(entry + '/'));
  assert.deepEqual(localFilesLoaded().filter((file) => !inSite(file)), []);
  assert.ok(copied.includes('index.html'));
});

test('the Pages site leaves out the tests, tools and docs', () => {
  for (const dir of ['test', 'tools', 'docs']) assert.ok(!copied.includes(dir), dir);
});
