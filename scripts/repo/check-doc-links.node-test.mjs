import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localLinkTargets, markdownAnchors, checkDocLinks } from './check-doc-links.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

test('resolves local links and skips anchors, external links, and fenced examples', () => {
  assert.deepEqual(localLinkTargets('/repo/docs/guide.md', '[Schema](SCHEMA.md#owner) [UI](../packages/ui/DESIGN.md) [Web](https://example.invalid) [Section](#section)\n```\n[Example](missing.md)\n```'),
    ['/repo/docs/SCHEMA.md', '/repo/packages/ui/DESIGN.md']);
});

test('heading anchors include duplicate suffixes, Unicode and explicit IDs', () => {
  assert.deepEqual([...markdownAnchors('# Setup\n## Setup\n## Café & `tools`\n<a id="custom"></a>\n```\n# Hidden\n```')],
    ['setup', 'setup-1', 'café--tools', 'custom']);
});

test('maintained guides need complete index metadata and valid anchors', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'jobpulse-docs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['docs', 'packages/ui', 'services/scraper']) mkdirSync(join(root, dir), { recursive: true });
  for (const file of ['README.md', 'AGENTS.md']) writeFileSync(join(root, file), '# Root\n');
  writeFileSync(join(root, 'docs/GUIDE.md'), '# Setup\n[Local](#setup)\n');
  const index = join(root, 'docs/README.md');
  writeFileSync(index, '| [Guide](GUIDE.md) | change | owner | |\n');
  assert.throws(() => checkDocLinks(root), /missing documentation index metadata/);
  writeFileSync(index, '| [Guide](GUIDE.md#absent) | change | owner | Current policy |\n');
  assert.throws(() => checkDocLinks(root), /missing anchor/);
  writeFileSync(index, '| [Guide](GUIDE.md#setup) | change | owner | Current policy |\n');
  assert.doesNotThrow(() => checkDocLinks(root));
  writeFileSync(join(root, 'docs/GUIDE.md'), '# Setup\n[Broken](#missing)\n');
  assert.throws(() => checkDocLinks(root), /missing anchor/);
});

test('rejects drift in documented source paths and package scripts', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'jobpulse-docs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, contents = '') {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }

  write('README.md', '# Root\n');
  write('AGENTS.md', '# Agent guide\n');
  write('docs/README.md', '| [Guide](GUIDE.md) | change | owner | Current policy |\n');
  write('scripts/repo/check-doc-links.mjs');
  write('src/locales/en/translation.json', '{}\n');
  write('supabase/tests/tenancy.sql', 'select 1;\n');
  write('package.json', JSON.stringify({ scripts: { lint: 'exit 0' } }));
  write('packages/ui/package.json', JSON.stringify({
    name: '@jae-labs/ui',
    scripts: { 'test:browser': 'exit 0' },
  }));
  mkdirSync(join(root, 'services/scraper'), { recursive: true });

  const guide = 'docs/GUIDE.md';
  write(guide, [
    '`scripts/repo/check-doc-links.mjs`',
    '`src/locales/{en,pt-BR}/translation.json`',
    '`supabase/tests/*.sql`',
    '`pnpm run lint`',
    '`pnpm --filter @jae-labs/ui run test:browser`',
  ].join('\n'));
  assert.doesNotThrow(() => checkDocLinks(root));

  write(guide, [
    '`scripts/retired-doc-check.mjs`',
    '`src/locales/{fr,de}/translation.json`',
    '`supabase/tests/*.json`',
    '`pnpm run test:browser`',
    '`pnpm --filter @jae-labs/ui run lint`',
    '`pnpm --filter @jae-labs/retired run test:browser`',
  ].join('\n'));
  assert.throws(() => checkDocLinks(root), error => {
    assert.deepEqual(error.message.split('\n').map(line => line.replace(join(root, guide) + ': ', '')).sort(), [
      'missing source path scripts/retired-doc-check.mjs',
      'missing source path src/locales/{fr,de}/translation.json',
      'missing source path supabase/tests/*.json',
      'missing package script pnpm run test:browser',
      'missing package script pnpm --filter @jae-labs/ui run lint',
      'missing package for pnpm --filter @jae-labs/retired run test:browser',
    ].sort());
    return true;
  });
});
