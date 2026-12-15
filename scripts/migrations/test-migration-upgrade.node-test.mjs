import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { planUpgrade } from './test-migration-upgrade.mjs';

const first = { name: '20260101000000_first.sql', oid: 'a'.repeat(40), mode: '100644' };
const second = { name: '20260102000000_second.sql', oid: 'b'.repeat(40), mode: '100644' };
const third = { name: '20260103000000_third.sql', oid: 'c'.repeat(40), mode: '100644' };

test('only new migrations are selected, in version order', () => {
  const { baseline, additions } = planUpgrade([first], [third, first, second]);
  assert.deepEqual(baseline.map(({ name }) => name), [first.name]);
  assert.deepEqual(additions.map(({ name }) => name), [second.name, third.name]);
  assert.deepEqual(planUpgrade([first], [first]).additions, []);
});

test('applied migration edits, removals, and renames fail before the upgrade', () => {
  assert.throws(() => planUpgrade([first], [{ ...first, oid: second.oid }]), /Applied migration modified/);
  assert.throws(() => planUpgrade([first], []), /Applied migration removed or renamed/);
  assert.throws(() => planUpgrade([first], [{ ...first, name: '20260101000000_renamed.sql' }]),
    /Applied migration removed or renamed/);
});

test('duplicate versions, out-of-order versions, and non-regular SQL files fail', () => {
  assert.throws(() => planUpgrade([first], [first, { ...second, name: '20260101000000_duplicate.sql' }]),
    /Duplicate migration version/);
  assert.throws(() => planUpgrade([second], [second, first]), /must sort after/);
  assert.throws(() => planUpgrade([first], [first, { ...second, mode: '120000' }]), /regular SQL files/);
  assert.throws(() => planUpgrade([first], [first, { ...second, name: 'nested/20260102000000_second.sql' }]),
    /regular SQL files/);
});

test('a pinned Git merge replays base, persists fixture, upgrades in place and cleans up', {
  skip: process.platform === 'win32',
}, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'jobpulse-upgrade-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const bin = join(temp, 'bin');
  const scratch = join(temp, 'scratch');
  for (const dir of ['bin', 'scratch', 'scripts/migrations', 'supabase/migrations', 'supabase/tests/migration-upgrade']) {
    mkdirSync(join(temp, dir), { recursive: true });
  }
  copyFileSync(join(import.meta.dirname, 'test-migration-upgrade.mjs'), join(temp, 'scripts/migrations/test-migration-upgrade.mjs'));
  writeFileSync(join(temp, 'supabase/config.toml'), '[db]\nmajor_version = 17\n');
  writeFileSync(join(temp, 'supabase/tests/migration-upgrade/seed.sql'), 'SELECT 10;');
  writeFileSync(join(temp, 'supabase/tests/migration-upgrade/assert.sql'), 'SELECT 20;');
  writeFileSync(join(temp, 'supabase/migrations', first.name), 'SELECT 1;');

  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Migration Fixture', '-c', 'user.email=fixture@example.invalid',
      ...args], { cwd: temp, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  git('add', 'supabase');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('checkout', '-qb', 'candidate');
  writeFileSync(join(temp, 'supabase/migrations', second.name), 'SELECT 2;');
  git('add', 'supabase/migrations');
  git('commit', '-qm', 'candidate');
  git('checkout', '-q', 'main');
  git('merge', '--no-ff', '-qm', 'PR merge', 'candidate');
  const target = git('rev-parse', 'HEAD');

  // Command doubles verify the actual process boundary and order without requiring Docker for unit tests.
  const cli = `#!${process.execPath}
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [command, subcommand, flag] = process.argv.slice(2);
const files = () => fs.readdirSync('supabase/migrations').sort();
const project = /project_id = "([^"]+)"/.exec(fs.readFileSync('supabase/config.toml', 'utf8'))[1];
assert.ok(project.startsWith('jobpulse-upgrade-'));
assert.equal(process.env.DOCKER_HOST, 'unix:///var/run/docker.sock');
assert.equal(process.env.SUPABASE_ACCESS_TOKEN, undefined);
if (path.basename(process.argv[1]) === 'supabase') {
  if (command === 'db' && subcommand === 'start') {
    assert.deepEqual(files(), []);
  } else if (command === 'db' && subcommand === 'query') {
    assert.deepEqual(process.argv.slice(4), ['--local', '--output', 'json', '--agent', 'no']);
    const statement = fs.readFileSync(0, 'utf8');
    if (statement.includes('schema_migrations')) {
      const ledger = fs.readFileSync('ledger', 'utf8');
      process.stdout.write(JSON.stringify(ledger.split('\\n').map(version => ({ version }))));
    } else if (statement === 'SELECT 10;') fs.writeFileSync('fixture', 'seeded');
    else if (statement === 'SELECT 20;') {
      fs.writeFileSync('fixture', fs.readFileSync('fixture', 'utf8') === 'seeded' ? 'seeded and checked' : 'checked twice');
    } else assert.fail('Unexpected SQL');
  } else if (command === 'migration' && subcommand === 'up') {
    assert.equal(flag, '--local');
    const before = fs.existsSync('ledger') ? fs.readFileSync('ledger', 'utf8') : '';
    if (before) {
      assert.deepEqual(files(), [${JSON.stringify(first.name)}, ${JSON.stringify(second.name)}]);
      assert.equal(fs.readFileSync('fixture', 'utf8'), 'seeded and checked');
      assert.equal(fs.readFileSync('supabase/migrations/${second.name}', 'utf8'), 'SELECT 2;');
    } else {
      assert.deepEqual(files(), [${JSON.stringify(first.name)}]);
      assert.equal(fs.readFileSync('supabase/migrations/${first.name}', 'utf8'), 'SELECT 1;');
    }
    fs.writeFileSync('ledger', files().map(file => file.split('_')[0]).join('\\n'));
  } else if (command === 'stop') {
    assert.deepEqual(process.argv.slice(3), ['--project-id', project, '--no-backup']);
    assert.equal(fs.readFileSync('fixture', 'utf8'), 'checked twice');
  } else {
    assert.fail('Unexpected Supabase command');
  }
} else {
  assert.equal(command, 'info');
  assert.match(fs.readFileSync('supabase/config.toml', 'utf8'), /port = 55432/);
}
`;
  writeFileSync(join(bin, 'docker'), cli, { mode: 0o700 });
  writeFileSync(join(bin, 'supabase'), cli, { mode: 0o700 });
  const result = spawnSync(process.execPath, ['scripts/migrations/test-migration-upgrade.mjs', base, target], {
    cwd: temp,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: scratch, SUPABASE_ACCESS_TOKEN: 'synthetic-only' },
    timeout: 15_000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS Upgrade: check persisted fixture rows and ownership/);
  assert.match(result.stdout, /PASS Infrastructure: remove isolated project/);
  assert.deepEqual(readdirSync(scratch), []);
});
