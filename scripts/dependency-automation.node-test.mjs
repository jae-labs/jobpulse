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

test('CI preserves PR triggers and invokes the central organization JobPulse profile', () => {
  const { on, permissions, concurrency, jobs } = readYaml('.github/workflows/ci.yml');
  assert.deepEqual(on.pull_request, { types: ['opened', 'synchronize', 'reopened', 'ready_for_review', 'edited'] });
  assert.deepEqual(on.push.branches, ['main']);
  assert.deepEqual(Object.keys(on).sort(), ['pull_request', 'push', 'workflow_dispatch']);
  assert.deepEqual(permissions, {});
  assert.equal(concurrency.group, '${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}');
  assert.equal(concurrency['cancel-in-progress'], true);
  const shared = jobs['shared-ci'];
  assert.match(shared.uses, /^jae-labs\/\.github\/\.github\/workflows\/ci-jobpulse\.yml@main$/);
  assert.deepEqual(shared.permissions, { contents: 'read', actions: 'read', checks: 'read', 'pull-requests': 'read' });
  assert.deepEqual(shared.secrets, { HONEYCOMB_API_KEY: '${{ secrets.HONEYCOMB_API_KEY }}' });
  assert.equal(shared.if, undefined);
});

test('one permissionless CI Gate propagates the organization result with optional telemetry', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const gate = jobs['ci-gate'];
  assert.deepEqual(Object.keys(jobs).sort(), ['ci-gate', 'publish-coverage', 'shared-ci']);
  assert.equal(Object.values(jobs).filter((job) => job.name === 'CI Gate').length, 1);
  assert.equal(gate.name, 'CI Gate');
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['shared-ci']);
  assert.deepEqual(gate.permissions, {});
  assert.equal(gate.steps.length, 4);
  const [start, step, setup, publish] = gate.steps;
  assert.equal(start.id, 'honeycomb_job_started');
  assert.equal(setup.id, 'honeycomb_buildevents');
  assert.equal(publish.name, 'Publish Honeycomb job timing');
  for (const telemetry of [start, setup, publish]) {
    assert.equal(telemetry['continue-on-error'], true);
  }
  assert.equal(setup.env.HONEYCOMB_API_KEY, '${{ secrets.HONEYCOMB_API_KEY }}');
  assert.equal(setup.with['send-init-event'], 'false');
  assert.equal(publish.if, "${{ !cancelled() && steps.honeycomb_buildevents.outcome == 'success' }}");
  assert.match(step.uses, /^jae-labs\/\.github\/\.github\/actions\/ci-gate-results@[a-f0-9]{40}$/);
  assert.deepEqual(JSON.parse(step.with.expected), { 'shared-ci': 'success' });
  assert.deepEqual(JSON.parse(step.with.actual), { 'shared-ci': '${{ needs.shared-ci.result }}' });
  assert.equal(step['continue-on-error'], undefined);
  assert.equal(step.env, undefined);
});

test('coverage publishing runs only after successful main CI and does not gate PRs', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const publisher = jobs['publish-coverage'];
  assert.equal(publisher.if, "${{ !cancelled() && needs.ci-gate.result == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}");
  assert.equal(publisher.needs, 'ci-gate');
  assert.deepEqual(publisher.permissions, { contents: 'read', 'id-token': 'write' });
  assert.match(publisher.uses, /^jae-labs\/\.github\/\.github\/workflows\/publish-jobpulse-coverage\.yml@main$/);
  assert.equal(publisher.uses.split('@')[1], jobs['shared-ci'].uses.split('@')[1]);
  assert.deepEqual(publisher.secrets, { HONEYCOMB_API_KEY: '${{ secrets.HONEYCOMB_API_KEY }}' });
});
