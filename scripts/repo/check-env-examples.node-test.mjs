import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingRequiredKeys } from './check-env-examples.mjs';

test('frontend requires a URL and either browser key, with blank placeholders accepted', () => {
  const root = '.env.example';
  assert.deepEqual(missingRequiredKeys(root, 'VITE_SUPABASE_URL=\nVITE_SUPABASE_PUBLISHABLE_KEY='), []);
  assert.deepEqual(missingRequiredKeys(root, 'VITE_SUPABASE_URL=\nVITE_SUPABASE_ANON_KEY='), []);
  assert.deepEqual(missingRequiredKeys(root, 'VITE_SUPABASE_URL=\n# VITE_SUPABASE_PUBLISHABLE_KEY='), [
    ['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY'],
  ]);
  assert.deepEqual(missingRequiredKeys(root, 'VITE_SUPABASE_PUBLISHABLE_KEY='), [['VITE_SUPABASE_URL']]);
});

test('scraper requires only its own URL and service role key', () => {
  const scraper = 'services/scraper/.env.example';
  assert.deepEqual(missingRequiredKeys(scraper, 'SUPABASE_URL=\nSUPABASE_SERVICE_ROLE_KEY='), []);
  assert.deepEqual(missingRequiredKeys(scraper, 'SUPABASE_URL=\nVITE_SUPABASE_ANON_KEY='), [
    ['SUPABASE_SERVICE_ROLE_KEY'],
  ]);
});

test('Edge Functions require only the manually configured production origins key', () => {
  const edge = 'supabase/functions/.env.example';
  assert.deepEqual(missingRequiredKeys(edge, 'ALLOWED_ORIGINS='), []);
  assert.deepEqual(missingRequiredKeys(edge, '# ALLOWED_ORIGINS='), [['ALLOWED_ORIGINS']]);
  assert.deepEqual(missingRequiredKeys(edge, 'OTHER="first line\nALLOWED_ORIGINS=\nlast line"'), [['ALLOWED_ORIGINS']]);
});
