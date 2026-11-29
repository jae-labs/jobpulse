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

test('CI covers PR updates without branch or path filters and verifies both lockfiles', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  const pullRequest = workflow.on.pull_request;
  assert.deepEqual(Object.keys(pullRequest), ['types']);
  for (const type of ['opened', 'synchronize', 'reopened', 'edited']) {
    assert.ok(pullRequest.types.includes(type), `Missing pull_request ${type} trigger`);
  }
  assert.equal(workflow.on.pull_request_target, undefined);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  for (const job of Object.values(workflow.jobs)) assert.equal(job.if, undefined);
  assert.match(workflow.jobs.check.steps.map((step) => step.run).join('\n'), /pnpm install --frozen-lockfile/);
  assert.match(workflow.jobs['scraper-check'].steps.map((step) => step.run).join('\n'), /uv lock --check/);
});

test('telemetry failures do not block CI checks', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    const telemetry = job.steps.filter((step) => step.uses?.startsWith('honeycombio/gha-buildevents@'));
    assert.equal(telemetry.length, 1, `${name} must have one telemetry step`);
    assert.equal(telemetry[0]['continue-on-error'], true, `${name} telemetry must not block checks`);
    for (const step of job.steps.filter((entry) => entry !== telemetry[0])) {
      assert.notEqual(step['continue-on-error'], true, `${name}: ${step.name} must remain blocking`);
    }
  }
});
