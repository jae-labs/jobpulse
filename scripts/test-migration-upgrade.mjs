import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const migrationPath = 'supabase/migrations/';
const migrationName = /^(\d{14})_[a-zA-Z0-9_-]+\.sql$/;
const objectID = /^[a-f0-9]{40}$/;
const ledgerQuery = 'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;';

export function planUpgrade(base, candidate) {
  function index(migrations) {
    const versions = new Set();
    const files = new Map();
    for (const migration of migrations) {
      const match = migrationName.exec(migration.name);
      if (!match || !/^100(?:644|755)$/.test(migration.mode) || !objectID.test(migration.oid)) {
        throw new Error('Migration files must be regular SQL files named YYYYMMDDHHMMSS_description.sql.');
      }
      const [, version] = match;
      if (versions.has(version)) throw new Error(`Duplicate migration version ${version}.`);
      versions.add(version);
      files.set(migration.name, { ...migration, version });
    }
    return files;
  }

  const before = index(base);
  const after = index(candidate);
  for (const [name, migration] of before) {
    const replacement = after.get(name);
    if (!replacement) throw new Error(`Applied migration removed or renamed: ${name}. Append a new migration instead.`);
    if (replacement.oid !== migration.oid || replacement.mode !== migration.mode) {
      throw new Error(`Applied migration modified: ${name}. Append a new migration instead.`);
    }
  }

  const ordered = (files) => [...files.values()].sort((a, b) => a.version.localeCompare(b.version));
  const baseline = ordered(before);
  const additions = ordered(after).filter((migration) => !before.has(migration.name));
  if (additions.length && !baseline.length) throw new Error('The PR base has no migration history to rehearse against.');
  if (additions.some(({ version }) => version <= baseline.at(-1)?.version)) {
    throw new Error('New migration versions must sort after the latest applied migration on the PR base.');
  }
  return { baseline, additions };
}

function git(args, encoding = 'utf8') {
  const result = spawnSync('git', args, { cwd: root, encoding, timeout: 15_000, maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('Could not read the pinned Git object. Check the CI checkout and fetch depth.');
  return result.stdout;
}

function migrationsAt(revision) {
  return git(['ls-tree', '-r', '-z', revision, '--', migrationPath]).split('\0').filter(Boolean).map((entry) => {
    const tab = entry.indexOf('\t');
    const [mode, , oid] = entry.slice(0, tab).split(' ');
    return { mode, oid, name: entry.slice(tab + 1 + migrationPath.length) };
  }).filter(({ name }) => name.toLowerCase().endsWith('.sql'));
}

function runStage(stage, command, args, options) {
  const result = spawnSync(command, args, { maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', ...options });
  if (result.status !== 0) {
    const output = result.stdout + '\n' + result.stderr;
    const filename = [...output.matchAll(/Applying migration (\d{14}_[a-zA-Z0-9_-]+\.sql)/g)].at(-1)?.[1];
    const state = /(?:SQLSTATE[ :]+|ERROR:\s+)([0-9A-Z]{5})\b/.exec(output)?.[1];
    const reason = result.error?.code || (result.signal ? `signal ${result.signal}` : `exit ${result.status}`);
    const details = [reason, filename, state && `SQLSTATE ${state}`].filter(Boolean).join(', ');
    // CLI diagnostics can include connection strings or SQL text. Report only known-safe tokens.
    throw new Error(`${stage} failed (${details}).`);
  }
  console.log(`PASS ${stage}`);
  return result.stdout;
}

function runUpgrade(base, target) {
  if (!objectID.test(base) || !objectID.test(target)) {
    throw new Error('Usage: node scripts/test-migration-upgrade.mjs <full PR base SHA> <full PR merge SHA>');
  }
  const parents = git(['rev-list', '--parents', '-n', '1', target]).trim().split(' ');
  if (git(['rev-parse', 'HEAD']).trim() !== target) throw new Error('The checked-out revision does not match the candidate.');
  if (process.env.GITHUB_EVENT_NAME === 'merge_group') {
    // A group can contain several queued changes; its queue base need not be HEAD^1.
    git(['merge-base', '--is-ancestor', base, target]);
  } else if (parents.length !== 3 || parents[1] !== base) {
    throw new Error('The checked-out PR merge commit must have the exact PR base as its first parent.');
  }

  const { baseline, additions } = planUpgrade(migrationsAt(base), migrationsAt(target));
  // Exercise the real stack on checker changes, even when the PR has no application migration.
  const implementationChanged = !additions.length && git(['diff', '--name-only', base, target, '--',
    'scripts/test-migration-upgrade.mjs', 'supabase/tests/migration-upgrade/']).trim().length > 0;
  if (!additions.length && !implementationChanged) {
    console.log('No new migrations or rehearsal implementation changes; skipping the upgrade rehearsal.');
    return;
  }
  const probe = implementationChanged ? {
    version: '20991231235959',
    name: '20991231235959_ci_rehearsal_probe.sql',
    sql: `CREATE SCHEMA jobpulse_upgrade_smoke;
CREATE TABLE jobpulse_upgrade_smoke.fixture_count AS
  SELECT count(*) AS observed FROM public.user_job_statuses WHERE job_id = -8150001;
`,
  } : null;
  if (probe && (!baseline.length || probe.version <= baseline.at(-1).version)) {
    throw new Error('The CI-only smoke migration must come after the base migration history.');
  }

  const config = git(['show', `${base}:supabase/config.toml`]);
  const dbConfig = /^\[db\][^\S\n]*\n([^\[]*)/m.exec(config)?.[1];
  const major = /^major_version\s*=\s*(\d{2})\s*(?:#.*)?$/m.exec(dbConfig ?? '')?.[1];
  if (!major) throw new Error('Could not read the PostgreSQL major version from the PR base config.');
  const project = `jobpulse-upgrade-${randomUUID()}`;
  const scratch = mkdtempSync(join(tmpdir(), 'jobpulse-upgrade-'));
  const supabase = join(scratch, 'supabase');
  const migrations = join(supabase, 'migrations');
  const home = join(scratch, 'home');
  const fixture = (name) => git(['show', `${target}:supabase/tests/migration-upgrade/${name}`]);
  // Do not inherit Docker contexts, Supabase credentials, or any of the developer's dotenv files.
  const env = { PATH: process.env.PATH, HOME: home, DOCKER_HOST: 'unix:///var/run/docker.sock', CI: 'true' };
  const exec = (stage, command, args, timeout, input) =>
    runStage(stage, command, args, { cwd: scratch, env, timeout, input, killSignal: 'SIGKILL' });
  // The pinned CLI resolves the generated project's local database without relying on container names.
  const sql = (stage, input) => exec(stage, 'supabase', ['db', 'query', '--local',
    '--output', 'json', '--agent', 'no'], 45_000, input);
  const rows = (stage, input) => {
    const result = JSON.parse(sql(stage, input));
    if (!Array.isArray(result)) throw new Error(`${stage} did not return JSON rows.`);
    return result;
  };
  const write = (entries) => {
    for (const { name, oid } of entries) {
      writeFileSync(join(migrations, name), git(['cat-file', 'blob', oid], 'buffer'), { flag: 'wx' });
    }
  };
  const verifyLedger = (stage, expected) => {
    const versions = rows(stage, ledgerQuery).map(({ version }) => version);
    if (versions.join(',') !== expected.map(({ version }) => version).join(',')) {
      throw new Error(`${stage} did not match the expected migration versions.`);
    }
  };

  let bootAttempted = false;
  try {
    mkdirSync(migrations, { recursive: true });
    mkdirSync(home);
    // DB-only startup still initializes the managed Auth, Storage, and Realtime schemas.
    writeFileSync(join(supabase, 'config.toml'), `project_id = "${project}"
[db]
port = 55432
shadow_port = 55430
major_version = ${major}
[db.seed]
enabled = false
[auth]
enabled = true
[storage]
enabled = true
[realtime]
enabled = true
`);
    exec('Infrastructure: local Docker preflight', 'docker', ['info', '--format', '{{.ServerVersion}}'], 15_000);
    bootAttempted = true;
    exec('Infrastructure: start isolated local Supabase', 'supabase', ['db', 'start'], 240_000);
    write(baseline);
    exec('Base: apply pinned migration history', 'supabase', ['migration', 'up', '--local'], 90_000);
    verifyLedger('Base: read migration ledger', baseline);
    sql('Fixture: seed synthetic rows', fixture('seed.sql'));
    const assertions = fixture('assert.sql');
    sql('Fixture: check pre-upgrade invariants', assertions);

    write(additions);
    if (probe) {
      writeFileSync(join(migrations, probe.name), probe.sql, { flag: 'wx' });
      console.log('Rehearsal implementation changed; using a migration generated only inside the disposable project.');
    } else {
      console.log(`New migration files: ${additions.map(({ name }) => name).join(', ')}`);
    }
    exec('Upgrade: apply only new migrations', 'supabase', ['migration', 'up', '--local'], 120_000);
    verifyLedger('Upgrade: read migration ledger', [...baseline, ...additions, ...(probe ? [probe] : [])]);
    sql('Upgrade: check persisted fixture rows and ownership', assertions);
    if (probe && Number(rows('Upgrade: read CI-only migration probe',
      'SELECT observed FROM jobpulse_upgrade_smoke.fixture_count;')[0]?.observed) !== 2) {
      throw new Error('The CI-only migration probe did not see both pre-existing rows.');
    }
  } finally {
    try {
      if (bootAttempted) {
        exec('Infrastructure: remove isolated project', 'supabase',
          ['stop', '--project-id', project, '--no-backup'], 20_000);
      }
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    runUpgrade(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
