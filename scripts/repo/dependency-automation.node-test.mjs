import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const readYaml = (path) => parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

const readJson = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

test('Renovate extends the org preset and preserves storybook and supabase rules', () => {
  const config = readJson('.github/renovate.json');
  assert.deepEqual(config.extends, ['github>jae-labs/.github']);
  assert.ok(config.packageRules.some((rule) => (
    rule.groupName === 'storybook' &&
    rule.matchPackageNames.includes('storybook')
  )));
  assert.ok(config.packageRules.some((rule) => (
    rule.matchFileNames?.includes('services/scraper/**') &&
    rule.matchPackageNames?.includes('supabase') &&
    rule.allowedVersions === '<3.0.0'
  )));
});

test('CI preserves PR triggers, canonical concurrency, and shared org security workflows', () => {
  const { on, permissions, concurrency, jobs } = readYaml('.github/workflows/ci.yml');
  assert.deepEqual(on.pull_request, { types: ['opened', 'synchronize', 'reopened'] });
  assert.deepEqual(Object.keys(on).sort(), ['pull_request', 'workflow_dispatch']);
  assert.deepEqual(permissions, {});
  assert.equal(concurrency.group, 'ci-${{ github.event.pull_request.number || github.ref }}');
  assert.equal(concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
  assert.deepEqual(Object.keys(jobs), ['shared-ci', 'ci-gate']);
  assert.match(jobs['shared-ci'].uses, /^jae-labs\/\.github\/\.github\/workflows\/repo-jobpulse-ci\.yml@(?:main|[a-f0-9]{40})$/);
  assert.deepEqual(jobs['shared-ci'].permissions, {
    contents: 'read', actions: 'read', checks: 'read', 'pull-requests': 'read',
  });
});

test('one permissionless CI Gate evaluates all required jobs without inline telemetry boilerplate', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const gate = jobs['ci-gate'];
  assert.equal(Object.values(jobs).filter((job) => job.name === 'CI Gate').length, 1);
  assert.equal(gate.name, 'CI Gate');
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['shared-ci']);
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
  assert.deepEqual(expected, { 'shared-ci': 'success' });
  for (const id of gate.needs) {
    assert.equal(actual[id], `\${{ needs.${id}.result }}`);
  }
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
  assert.match(publisher.uses, /^jae-labs\/\.github\/\.github\/workflows\/repo-jobpulse-coverage\.yml@(?:main|[a-f0-9]{40})$/);
});
