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
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.concurrency.group, '${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}');
  assert.equal(workflow.concurrency['cancel-in-progress'], true);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name !== 'repository-checks' && name !== 'publish-coverage') assert.equal(job.if, undefined);
  }
  const gate = workflow.jobs['repository-checks'];
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['check', 'tenant-isolation', 'scraper-check']);
  assert.match(gate.steps[0].run, /all\(\.\[\]; \.result == "success"\)/);
  assert.match(workflow.jobs.check.steps.map((step) => step.run).join('\n'), /pnpm install --frozen-lockfile/);
  assert.match(workflow.jobs['scraper-check'].steps.map((step) => step.run).join('\n'), /uv lock --check/);
});

test('CI validates workflows and pins every action to a full commit SHA', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  const lint = workflow.jobs.check.steps.find((step) => step.name === 'Validate GitHub Actions workflows');
  assert.match(lint?.run ?? '', /sha256sum --check/);
  assert.match(lint?.run ?? '', /\/tmp\/actionlint\b/);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    for (const step of job.steps.filter((entry) => entry.uses)) {
      assert.match(step.uses, /^[^@]+@[a-f0-9]{40}$/, `${name}: action must use a full commit SHA`);
    }
  }
});

test('telemetry failures do not block CI checks', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  assert.equal(workflow.env.HAS_HONEYCOMB_KEY, "${{ secrets.HONEYCOMB_API_KEY != '' }}");
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === 'repository-checks' || name === 'publish-coverage') {
      assert.ok(job.steps.every((step) => step['continue-on-error'] !== true));
      continue;
    }
    const telemetry = job.steps.filter((step) => step.uses?.startsWith('honeycombio/gha-buildevents@'));
    assert.equal(telemetry.length, 1, `${name} must have one telemetry step`);
    assert.equal(telemetry[0].if, "env.HAS_HONEYCOMB_KEY == 'true'");
    assert.equal(telemetry[0]['continue-on-error'], true, `${name} telemetry must not block checks`);
    for (const step of job.steps.filter((entry) => entry !== telemetry[0])) {
      assert.notEqual(step['continue-on-error'], true, `${name}: ${step.name} must remain blocking`);
    }
  }
});

test('coverage publishing runs only after successful main CI and does not gate PRs', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const publisher = jobs['publish-coverage'];
  assert.equal(publisher.if, "github.event_name == 'push' && github.ref == 'refs/heads/main'");
  assert.equal(publisher.needs, 'repository-checks');
  assert.equal(publisher['continue-on-error'], true);
  assert.deepEqual(publisher.permissions, { contents: 'read', 'id-token': 'write' });
  assert.equal(publisher.steps.some((step) => step.uses?.startsWith('honeycombio/')), false);

  const artifact = jobs.check.steps.find((step) => step.name === 'Upload coverage report');
  const download = publisher.steps.find((step) => step.uses?.startsWith('actions/download-artifact@'));
  assert.equal(artifact.with.name, 'test-coverage');
  assert.equal(download.with.name, artifact.with.name);
  assert.equal(download.with['run-id'], undefined);
  const upload = publisher.steps.find((step) => step.uses?.startsWith('codecov/codecov-action@'));
  assert.equal(upload.with.use_oidc, true);
  assert.equal(upload.with.disable_search, true);
  assert.deepEqual(upload.with.files.split(','), ['coverage/lcov.info', 'coverage/ui-browser/lcov.info']);
});
