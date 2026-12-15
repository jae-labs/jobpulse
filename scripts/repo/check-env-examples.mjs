import { spawnSync } from 'node:child_process';
import {
  closeSync, constants, fstatSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

const requiredKeys = {
  // The frontend prefers the publishable key but accepts the legacy anon key.
  '.env.example': [
    ['VITE_SUPABASE_URL'],
    ['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'],
  ],
  'services/scraper/.env.example': [
    ['SUPABASE_URL'],
    ['SUPABASE_SERVICE_ROLE_KEY'],
  ],
  // Supabase supplies its own URL and service key. Only the deployed CORS setting is manual.
  'supabase/functions/.env.example': [['ALLOWED_ORIGINS']],
};

export function missingRequiredKeys(example, contents) {
  const keys = parseEnv(contents);
  return requiredKeys[example].filter(group => !group.some(key => Object.hasOwn(keys, key)));
}

function readExample(path) {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(descriptor).isFile()) throw new Error('Expected a regular file');
    return readFileSync(descriptor, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

function lintExample(linter, contents) {
  const directory = mkdtempSync(join(tmpdir(), 'jobpulse-dotenv-'));
  try {
    // Lint the same trusted snapshot the key check read, not a second open of the template path.
    const snapshot = join(directory, '.env.example');
    writeFileSync(snapshot, contents, { flag: 'wx', mode: 0o600 });

    // Existing templates group keys by purpose. Suppress linter output to avoid logging values.
    const result = spawnSync(linter, ['check', '--skip-updates', '--ignore-checks', 'UnorderedKey', snapshot], {
      stdio: 'ignore',
    });
    return result.status === 0;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const linter = process.argv[2];
  if (!linter) {
    console.error('Usage: node scripts/repo/check-env-examples.mjs <dotenv-linter executable>');
    process.exit(1);
  }
  const cwd = resolve(import.meta.dirname, '../..');
  for (const example of Object.keys(requiredKeys)) {
    const path = resolve(cwd, example);
    let contents;
    let missing;
    try {
      contents = readExample(path);
      missing = missingRequiredKeys(example, contents);
    } catch {
      console.error(`${example}: could not read or parse the template as a regular file.`);
      process.exitCode = 1;
      continue;
    }

    for (const group of missing) {
      console.error(`${example}: missing required key ${group.join(' or ')}.`);
      process.exitCode = 1;
    }

    let valid = false;
    try {
      valid = lintExample(linter, contents);
    } catch {
      // Report only the template name, not snapshot contents or linter output.
    }
    if (!valid) {
      console.error(`${example}: dotenv-linter check failed.`);
      process.exitCode = 1;
    }
  }
  if (!process.exitCode) console.log('The three dotenv examples pass syntax and required-key checks.');
}
