import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
    if (!['repository-checks', 'publish-coverage', 'migration-rehearsal'].includes(name)) {
      assert.equal(job.if, undefined);
    }
  }
  const gate = workflow.jobs['repository-checks'];
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['check', 'tenant-isolation', 'scraper-check', 'migration-rehearsal']);
  assert.match(workflow.jobs.check.steps.map((step) => step.run).join('\n'), /pnpm install --frozen-lockfile/);
  assert.match(workflow.jobs['scraper-check'].steps.map((step) => step.run).join('\n'), /uv lock --check/);
});

test('migration rehearsal is PR-only and independent of the clean tenant suite', () => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const tenant = jobs['tenant-isolation'];
  const rehearsal = jobs['migration-rehearsal'];
  assert.equal(tenant.needs, undefined);
  assert.equal(rehearsal.needs, undefined);
  assert.equal(rehearsal.if, "github.event_name == 'pull_request'");
  assert.equal(rehearsal['runs-on'], tenant['runs-on']);
  const setup = rehearsal.steps.filter((step) => step.uses);
  const oldSetup = tenant.steps.filter((step) => /^(Checkout|Set up Node.js|Set up Supabase CLI)$/.test(step.name));
  assert.deepEqual(setup.map((step) => step.uses), oldSetup.map((step) => step.uses));
  assert.equal(setup[0].with['fetch-depth'], 2);
  assert.deepEqual(setup.slice(1).map((step) => step.with), oldSetup.slice(1).map((step) => step.with));
  const command = rehearsal.steps.find((step) => step.name === 'Rehearse forward migration on existing synthetic data');
  assert.equal(command['timeout-minutes'], 12);
  assert.deepEqual(command.env, {
    PR_BASE_SHA: '${{ github.event.pull_request.base.sha }}',
    PR_MERGE_SHA: '${{ github.sha }}',
  });
  assert.equal(command.run, 'node scripts/test-migration-upgrade.mjs "$PR_BASE_SHA" "$PR_MERGE_SHA"');
  assert.ok(tenant.steps.some((step) => step.run?.includes('supabase db reset --local')));
  assert.equal(tenant.steps.some((step) => step.run?.includes('test-migration-upgrade.mjs')), false);
});

test('the aggregate only permits the named skip outside pull requests', (t) => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const gate = jobs['repository-checks'].steps[0];
  assert.equal(gate.env.EVENT_NAME, '${{ github.event_name }}');
  const filter = /jq -e --arg event "\$EVENT_NAME" '([\s\S]+?)' > \/dev\/null/.exec(gate.run)?.[1];
  assert.ok(filter, 'Verify the actual jq policy from the required workflow gate');
  if (spawnSync('jq', ['--version']).error?.code === 'ENOENT') {
    // GitHub's Ubuntu runners provide jq; local developers can still run the structural tests without it.
    t.skip('jq is not installed');
    return;
  }
  for (const [event, migration, tenant, expected] of [
    ['pull_request', 'success', 'success', true],
    ['pull_request', 'skipped', 'success', false],
    ['pull_request', 'failure', 'success', false],
    ['pull_request', 'cancelled', 'success', false],
    ['pull_request', undefined, 'success', false],
    ['push', 'skipped', 'success', true],
    ['workflow_dispatch', 'skipped', 'success', true],
    ['push', 'skipped', 'failure', false],
    ['push', 'skipped', 'skipped', false],
    ['push', 'failure', 'success', false],
    ['merge_group', 'skipped', 'success', false],
  ]) {
    const results = {
      check: { result: 'success' },
      'scraper-check': { result: 'success' },
      'tenant-isolation': { result: tenant },
      ...(migration && { 'migration-rehearsal': { result: migration } }),
    };
    const result = spawnSync('jq', ['-e', '--arg', 'event', event, filter], {
      input: JSON.stringify(results),
      encoding: 'utf8',
    });
    assert.equal(result.status, expected ? 0 : 1, `${event}/${migration}/${tenant}: ${result.stderr}`);
  }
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
    if (['repository-checks', 'publish-coverage', 'migration-rehearsal'].includes(name)) {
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
  assert.equal(
    publisher.if,
    "${{ !cancelled() && needs.repository-checks.result == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}",
    'a successful main gate still permits coverage publishing when a PR-only upstream job is skipped',
  );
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
