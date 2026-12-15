import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const readYaml = (path) => parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

test('Dependabot uses the lockfile-aware ecosystems for the workspace and scraper', () => {
  const { updates } = readYaml('.github/dependabot.yml');
  assert.ok(updates.some((entry) => entry['package-ecosystem'] === 'npm' && entry.directory === '/'));
  const scraper = updates.filter((entry) => entry.directory === '/services/scraper');
  assert.deepEqual(scraper.map((entry) => entry['package-ecosystem']), ['uv']);
});

test('CI preserves PR triggers, canonical concurrency, and shared org security workflows', () => {
  const { on, permissions, concurrency, jobs } = readYaml('.github/workflows/ci.yml');
  assert.deepEqual(on.pull_request, { types: ['opened', 'synchronize', 'reopened'] });
  assert.deepEqual(Object.keys(on).sort(), ['pull_request', 'workflow_dispatch']);
  assert.deepEqual(permissions, {});
  assert.equal(concurrency.group, 'ci-${{ github.event.pull_request.number || github.ref }}');
  assert.equal(concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
  assert.match(jobs.security.uses, /^jae-labs\/\.github\/\.github\/workflows\/reusable-ci-security\.yml@main$/);
  assert.equal(jobs['dependency-review'], undefined);
  assert.equal(jobs.security.if, "github.event_name == 'pull_request'");
  assert.equal(jobs.security.permissions['pull-requests'], 'read');
  assert.equal(jobs.security.with?.['dependency-review'] ?? true, true);
});

test('one permissionless CI Gate evaluates all required jobs without inline telemetry boilerplate', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const gate = jobs['ci-gate'];
  assert.equal(Object.values(jobs).filter((job) => job.name === 'CI Gate').length, 1);
  assert.equal(gate.name, 'CI Gate');
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['changes', 'meta-check', 'check', 'tenant-isolation', 'migration-rehearsal', 'scraper-check', 'security', 'browser-tests']);
  assert.deepEqual(gate.permissions, {});
  assert.equal(gate.steps.length, 1);
  const [step] = gate.steps;
  assert.match(step.uses, /^jae-labs\/\.github\/\.github\/actions\/ci-gate-results@(?:main|[a-f0-9]{40})$/);
  assert.equal(step['continue-on-error'], undefined);
  assert.equal(step.env, undefined);
  const expected = JSON.parse(step.with.expected);
  const actual = JSON.parse(step.with.actual);
  assert.deepEqual(Object.keys(expected).sort(), [...gate.needs].sort());
  assert.deepEqual(Object.keys(actual).sort(), [...gate.needs].sort());
  assert.equal(expected.security, "${{ github.event_name == 'pull_request' && 'success' || 'skipped' }}");
  assert.equal(expected['browser-tests'], 'success');
  for (const id of gate.needs) {
    assert.equal(actual[id], `\${{ needs.${id}.result }}`);
  }
});

test('Chromium runs in the shared browser workflow on every CI invocation', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  assert.deepEqual(jobs['browser-tests'], {
    name: 'Browser Tests',
    uses: 'jae-labs/.github/.github/workflows/reusable-ci-browser.yml@main',
    permissions: { contents: 'read' },
    with: { 'package-manager': 'pnpm' },
  });
});

test('coverage publishing runs from standalone main workflow and does not gate PRs', () => {
  const ci = readYaml('.github/workflows/ci.yml');
  assert.equal(ci.jobs['publish-coverage'], undefined);

  const { on, permissions, concurrency, jobs } = readYaml('.github/workflows/coverage.yml');
  assert.deepEqual(on.push.branches, ['main']);
  assert.deepEqual(Object.keys(on).sort(), ['push', 'workflow_dispatch']);
  assert.deepEqual(permissions, {});
  assert.equal(concurrency.group, 'coverage-${{ github.ref }}');
  assert.equal(concurrency['cancel-in-progress'], false);
  const publisher = jobs['publish-coverage'];
  assert.deepEqual(publisher.permissions, { contents: 'read', 'id-token': 'write' });
  assert.match(publisher.uses, /^jae-labs\/\.github\/\.github\/workflows\/repo-jobpulse-coverage\.yml@main$/);
});
