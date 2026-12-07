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
  assert.deepEqual(Object.keys(workflow.on).sort(), ['pull_request', 'push', 'workflow_dispatch']);
  for (const key of ['check', 'tenant-isolation', 'scraper-check']) assert.equal(workflow.jobs[key].if, undefined);
  const gate = workflow.jobs['ci-gate'];
  assert.equal(gate.name, 'CI Gate');
  assert.equal(workflow.jobs['repository-checks'], undefined, 'Do not emit the retired aggregate job');
  assert.equal(Object.values(workflow.jobs).filter((job) => job.name === 'CI Gate').length, 1);
  assert.equal(gate.if, '${{ always() }}');
  assert.deepEqual([...gate.needs].sort(), Object.keys(workflow.jobs)
    .filter((name) => !['ci-gate', 'publish-coverage'].includes(name)).sort(),
  'Every CI validation job must be a CI Gate dependency');
  const scanner = workflow.jobs['security-delta'];
  assert.equal(scanner.if, "github.event_name == 'pull_request'");
  assert.equal(scanner.needs, undefined);
  assert.equal(scanner.secrets, undefined);
  assert.equal(scanner['continue-on-error'], undefined);
  assert.match(scanner.uses, /^jae-labs\/\.github\/\.github\/workflows\/security-delta-reusable\.yml@[a-f0-9]{40}$/);
  assert.match(workflow.jobs.check.steps.map((step) => step.run).join('\n'), /pnpm install --frozen-lockfile/);
  assert.match(workflow.jobs['scraper-check'].steps.map((step) => step.run).join('\n'), /uv lock --check/);
});

test('migration rehearsal covers PRs independently of the clean tenant suite', () => {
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
  assert.equal(setup[0].with['fetch-depth'], 0);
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

test('CI Gate fails closed for every applicable dependency on every supported event', (t) => {
  const { jobs } = readYaml('.github/workflows/ci.yml');
  const aggregate = jobs['ci-gate'];
  const gate = aggregate.steps.find((step) => step.name === 'Require all CI jobs to succeed');
  assert.ok(gate?.run, 'Execute the actual required gate step');
  if (spawnSync('jq', ['--version']).error?.code === 'ENOENT') return t.skip('jq is not installed');
  for (const event of ['pull_request', 'push', 'workflow_dispatch']) {
    const expected = Object.fromEntries(aggregate.needs.map((key) => {
      const condition = jobs[key].if;
      assert.ok(condition === undefined || condition === "github.event_name == 'pull_request'",
        `Test the updated event policy for ${key}`);
      return [key, { result: !condition || event === 'pull_request' ? 'success' : 'skipped' }];
    }));
    const verify = (data) => spawnSync('bash', ['-e', '-c', gate.run], {
      env: { ...process.env, GITHUB_EVENT_NAME: event, RESULTS: JSON.stringify(data) },
      encoding: 'utf8',
    });
    assert.equal(verify(expected).status, 0, event);
    for (const key of aggregate.needs) {
      const missing = { ...expected };
      delete missing[key];
      const result = expected[key].result;
      for (const state of ['success', 'failure', 'cancelled', 'skipped', 'missing']) {
        const run = verify(state === 'missing' ? missing : { ...expected, [key]: { result: state } });
        const scenario = `${event}/${key}/${state}`;
        if (state === result) {
          assert.equal(run.status, 0, scenario);
        } else {
          assert.ok(run.status > 0, scenario);
          assert.ok(run.stderr.includes(`${key}: expected ${result}, got ${state}`), scenario);
        }
      }
    }
    const extra = verify({ ...expected, unexpected: { result: 'success', outputs: { marker: 'opaque-output' } } });
    assert.ok(extra.status > 0, event);
    assert.ok(extra.stderr.includes('unexpected: expected no dependency, got success'), event);
    assert.ok(!extra.stderr.includes('opaque-output'), event);
  }
});

test('CI validates workflows and pins every action to a full commit SHA', () => {
  const workflow = readYaml('.github/workflows/ci.yml');
  const lint = workflow.jobs.check.steps.find((step) => step.name === 'Validate GitHub Actions workflows');
  assert.match(lint?.run ?? '', /sha256sum --check/);
  assert.match(lint?.run ?? '', /\/tmp\/actionlint\b/);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (job.uses) {
      assert.match(job.uses, /^(?:\.\/\.github\/workflows\/[\w-]+\.yml|[^@]+@[a-f0-9]{40})$/, `${name}: workflow must use a full commit SHA`);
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
    if (job.uses) {
      assert.equal(job.steps, undefined, 'Reusable scanner owns its steps');
      assert.equal(job.secrets, undefined, 'Do not pass telemetry credentials to the scanner');
      continue;
    }
    if (['codeql-result', 'codeql-delta'].includes(name)) {
      assert.equal(job.steps.length, 1, 'Isolate CodeQL verification from telemetry');
      assert.equal(job.steps[0].env, undefined);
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
    assert.equal(setup.env.HONEYCOMB_API_KEY, "${{ secrets.HONEYCOMB_API_KEY }}");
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
    "${{ !cancelled() && needs.ci-gate.result == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}",
    'a successful main gate still permits coverage publishing when a PR-only upstream job is skipped',
  );
  assert.equal(publisher.needs, 'ci-gate');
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
