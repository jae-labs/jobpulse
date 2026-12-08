import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parse } from 'yaml';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const require = createRequire(import.meta.url);
const nvmrcNode = read('.nvmrc').trim().replace(/^v/, '');
const workflow = parse(read('.github/workflows/ci.yml'));
const domNodeRange = require('jsdom/package.json').engines.node;

function supportsPinnedRelease(version, range) {
  const parts = version.split('.').map(Number);
  return range.split(' || ').some((alternative) => {
    const match = alternative.match(/^(\^|>=)(\d+)\.(\d+)\.(\d+)$/);
    assert.ok(match, `Unsupported Node engine clause: ${alternative}`);
    const minimum = match.slice(2).map(Number);
    if (match[1] === '^' && parts[0] !== minimum[0]) return false;
    for (let index = 0; index < parts.length; index += 1) {
      if (parts[index] !== minimum[index]) return parts[index] > minimum[index];
    }
    return true;
  });
}

test('local Node pin supports the installed DOM test runtime', () => {
  assert.ok(nvmrcNode, '.nvmrc must pin a Node release');
  assert.ok(supportsPinnedRelease(nvmrcNode, domNodeRange),
    `Node ${nvmrcNode} does not satisfy jsdom's ${domNodeRange}`);
});

test('CI pins Node setup to .nvmrc and delegates org security checks to @main', () => {
  const setupNode = workflow.jobs.check.steps.find(
    (s) => typeof s.uses === 'string' && s.uses.startsWith('actions/setup-node@'),
  );
  assert.ok(setupNode, 'check job must configure actions/setup-node');
  assert.equal(setupNode.with['node-version-file'], '.nvmrc');
  assert.match(workflow.jobs.security.uses,
    /^jae-labs\/\.github\/\.github\/workflows\/reusable-ci-security\.yml@main$/);
});

test('GitHub Actions runs tests on the Node release pinned in .nvmrc',
  { skip: process.env.GITHUB_ACTIONS !== 'true' }, () => {
    assert.equal(process.versions.node, nvmrcNode);
  });
