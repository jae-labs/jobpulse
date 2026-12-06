import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const readYaml = (path) => parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const TELEMETRY_PUBLISH = 'Publish Honeycomb job timing';
const isTelemetrySetup = (step) => step.id === 'honeycomb_buildevents';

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
  for (const type of ['opened', 'synchronize', 'reopened', 'ready_for_review', 'edited']) {
    assert.ok(pullRequest.types.includes(type), `Missing pull_request ${type} trigger`);
  }
  assert.equal(workflow.on.pull_request_target, undefined);
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.concurrency.group, '${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}');
  assert.equal(workflow.concurrency['cancel-in-progress'], true);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (!['repository-checks', 'repository-checks-compat', 'publish-coverage', 'migration-rehearsal', 'security-delta'].includes(name)) {
      assert.equal(job.if, undefined);
    }
  }
  const gate = workflow.jobs['repository-checks'];
  assert.equal(gate.name, 'CI Gate');
  const compat = workflow.jobs['repository-checks-compat'];
  assert.equal(compat.name, 'Repository checks');
  assert.equal(compat.if, '${{ always() }}');
  assert.deepEqual(compat.needs, ['repository-checks']);
  assert.deepEqual(compat.permissions, {});
  assert.equal(compat.steps.length, 1);
  assert.equal(compat.steps[0].env.GATE_RESULT, '${{ needs.repository-checks.result }}');
  assert.equal(compat.steps[0].run, 'test "$GATE_RESULT" = success');
  for (const result of ['success', 'failure', 'cancelled', 'skipped', '']) {
    const execution = spawnSync('sh', ['-c', compat.steps[0].run], { env: { ...process.env, GATE_RESULT: result } });
    assert.equal(execution.status === 0, result === 'success', result);
  }
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual(gate.needs, ['check', 'tenant-isolation', 'scraper-check', 'migration-rehearsal', 'security-delta']);
  const scanner = workflow.jobs['security-delta'];
  assert.equal(scanner.if, "github.event_name == 'pull_request'");
  assert.equal(scanner.needs, undefined);
  assert.equal(scanner.secrets, undefined);
  assert.equal(scanner['continue-on-error'], undefined);
  assert.match(scanner.uses, /^jae-labs\/\.github\/\.github\/workflows\/security-delta-reusable\.yml@[a-f0-9]{40}$/);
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
  const setup = rehearsal.steps.filter((step) => step.uses && !isTelemetrySetup(step));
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

test('the aggregate only permits the named skips outside pull requests', (t) => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const gate = jobs['repository-checks'].steps.find((step) => step.name === 'Require all CI jobs to succeed');
  assert.ok(gate, 'Required check must still validate its dependency results');
  assert.equal(gate.env.EVENT_NAME, '${{ github.event_name }}');
  const filter = /jq -e --arg event "\$EVENT_NAME" '([\s\S]+?)' > \/dev\/null/.exec(gate.run)?.[1];
  assert.ok(filter, 'Verify the actual jq policy from the required workflow gate');
  if (spawnSync('jq', ['--version']).error?.code === 'ENOENT') {
    // GitHub's Ubuntu runners provide jq; local developers can still run the structural tests without it.
    t.skip('jq is not installed');
    return;
  }
  for (const [event, migration, tenant, security, expected] of [
    ['pull_request', 'success', 'success', 'success', true],
    ['pull_request', 'skipped', 'success', 'success', false],
    ['pull_request', 'failure', 'success', 'success', false],
    ['pull_request', 'cancelled', 'success', 'success', false],
    ['pull_request', undefined, 'success', 'success', false],
    ['pull_request', 'success', 'success', 'failure', false],
    ['pull_request', 'success', 'success', 'cancelled', false],
    ['pull_request', 'success', 'success', 'skipped', false],
    ['pull_request', 'success', 'success', undefined, false],
    ['push', 'skipped', 'success', 'skipped', true],
    ['workflow_dispatch', 'skipped', 'success', 'skipped', true],
    ['push', 'skipped', 'failure', 'skipped', false],
    ['push', 'skipped', 'skipped', 'skipped', false],
    ['push', 'failure', 'success', 'skipped', false],
    ['push', 'skipped', 'success', 'failure', false],
    ['push', 'skipped', 'success', undefined, false],
    ['merge_group', 'skipped', 'success', 'skipped', false],
  ]) {
    const results = {
      check: { result: 'success' },
      'scraper-check': { result: 'success' },
      'tenant-isolation': { result: tenant },
      ...(migration && { 'migration-rehearsal': { result: migration } }),
      ...(security && { 'security-delta': { result: security } }),
    };
    const result = spawnSync('jq', ['-e', '--arg', 'event', event, filter], {
      input: JSON.stringify(results),
      encoding: 'utf8',
    });
    assert.equal(result.status, expected ? 0 : 1, `${event}/${migration}/${tenant}/${security}: ${result.stderr}`);
  }
});

test('CI validates workflows and pins every action to a full commit SHA', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  const lint = workflow.jobs.check.steps.find((step) => step.name === 'Validate GitHub Actions workflows');
  assert.match(lint?.run ?? '', /sha256sum --check/);
  assert.match(lint?.run ?? '', /\/tmp\/actionlint\b/);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (job.uses) {
      assert.match(job.uses, /^[^@]+@[a-f0-9]{40}$/, `${name}: workflow must use a full commit SHA`);
      assert.equal(job.steps, undefined);
      continue;
    }
    for (const step of job.steps.filter((entry) => entry.uses)) {
      assert.match(step.uses, /^[^@]+@[a-f0-9]{40}$/, `${name}: action must use a full commit SHA`);
    }
  }
});

test('telemetry failures do not block CI checks', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  assert.equal(workflow.env?.HAS_HONEYCOMB_KEY, undefined, 'Use the step-scoped telemetry key guard');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === 'security-delta') {
      assert.equal(job.steps, undefined, 'Reusable scanner owns its steps');
      assert.equal(job.secrets, undefined, 'Do not pass telemetry credentials to the scanner');
      continue;
    }
    if (name === 'repository-checks-compat') {
      assert.deepEqual(job.permissions, {});
      assert.equal(job.steps.length, 1, 'The legacy alias only mirrors CI Gate and emits no duplicate telemetry');
      assert.deepEqual(Object.keys(job.steps[0].env), ['GATE_RESULT']);
      assert.equal(job.steps[0].uses, undefined);
      assert.equal(job.steps[0]['continue-on-error'], undefined);
      continue;
    }
    const starts = job.steps.filter((step) => step.id === 'honeycomb_job_started');
    const installers = job.steps.filter((step) => step.uses?.startsWith('honeycombio/gha-buildevents@'));
    const publishers = job.steps.filter((step) => step.name === TELEMETRY_PUBLISH);
    assert.equal(starts.length, 1, `${name}: record timing once`);
    assert.equal(installers.length, 1, `${name}: install telemetry once`);
    assert.equal(publishers.length, 1, `${name}: publish one independent job trace`);
    const [start] = starts;
    const [setup] = installers;
    const [publish] = publishers;
    assert.ok(isTelemetrySetup(setup));
    assert.equal(job.steps[0], start);
    assert.deepEqual(job.steps.slice(-2), [setup, publish], `${name}: telemetry transport follows normal work`);
    assert.match(setup.if, /!cancelled\(\)/);
    assert.match(setup.if, /env\.HONEYCOMB_API_KEY != ''/);
    assert.match(setup.if, /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
    assert.match(setup.if, /github\.event\.pull_request\.user\.login != 'dependabot\[bot\]'/);
    assert.match(setup.if, /github\.actor != 'dependabot\[bot\]'/);
    assert.deepEqual(setup.with, { apikey: '${{ env.HONEYCOMB_API_KEY }}', dataset: 'gha-builds', 'send-init-event': 'false' });
    assert.equal(setup.env.HONEYCOMB_API_KEY, '${{ secrets.HONEYCOMB_API_KEY }}');
    assert.equal(publish.if, "${{ !cancelled() && steps.honeycomb_buildevents.outcome == 'success' }}");
    assert.equal(publish.env.CI_JOB_RESULT, '${{ job.status }}');
    assert.match(publish.run, /\$GITHUB_RUN_ID.*\$GITHUB_RUN_ATTEMPT.*\$GITHUB_JOB/);
    assert.match(publish.run, /buildevents build "\$trace_id" "\$CI_JOB_START" "\$CI_JOB_RESULT"/);
    for (const step of [setup, publish]) {
      assert.equal(step['timeout-minutes'], 1, `${name}: ${step.name} must be bounded`);
    }
    for (const step of job.steps) {
      const advisory = [start, setup, publish].includes(step);
      assert.equal(step['continue-on-error'] === true, advisory, `${name}: preserve failure behavior for ${step.name}`);
      if (step !== setup) assert.equal(step.env?.HONEYCOMB_API_KEY, undefined, `${name}: key belongs only to setup`);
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

  const artifact = jobs.check.steps.find((step) => step.name === 'Upload coverage report');
  const download = publisher.steps.find((step) => step.uses?.startsWith('actions/download-artifact@'));
  assert.equal(artifact.with.name, 'test-coverage');
  assert.equal(download.with.name, artifact.with.name);
  assert.equal(download.with['run-id'], undefined);
  const upload = publisher.steps.find((step) => step.uses?.startsWith('codecov/codecov-action@'));
  assert.ok(publisher.steps.indexOf(upload) < publisher.steps.findIndex(isTelemetrySetup), 'telemetry transport follows the Codecov upload');
  assert.equal(upload.with.use_oidc, true);
  assert.equal(upload.with.disable_search, true);
  assert.deepEqual(upload.with.files.split(','), ['coverage/lcov.info', 'coverage/ui-browser/lcov.info']);
});
