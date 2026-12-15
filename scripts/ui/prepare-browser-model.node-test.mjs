import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithRetry, parseRetryDelayMs } from './prepare-browser-model.mjs';

test('parseRetryDelayMs honors numeric Retry-After headers up to maxDelayMs', () => {
  const response = new Response(null, { status: 429, headers: { 'retry-after': '4' } });
  assert.equal(parseRetryDelayMs(response, 0, 1_000, 15_000), 4_000);

  const capped = new Response(null, { status: 429, headers: { 'retry-after': '120' } });
  assert.equal(parseRetryDelayMs(capped, 0, 1_000, 15_000), 15_000);
});

test('fetchWithRetry retries HTTP 429 and 503 responses before succeeding', async () => {
  const waits = [];
  const statuses = [429, 503, 200];
  let calls = 0;

  const response = await fetchWithRetry('https://example.test/asset', 'tokenizer_config.json', {
    fetchImpl: async () => {
      const status = statuses[calls];
      calls += 1;
      if (status === 429) {
        return new Response(null, { status, headers: { 'retry-after': '2' } });
      }
      return new Response('ok', { status });
    },
    sleep: async (ms) => { waits.push(ms); },
    baseDelayMs: 500,
  });

  assert.equal(response.status, 200);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [2_000, 1_000]);
});

test('fetchWithRetry fails immediately on non-retryable HTTP errors', async () => {
  const waits = [];
  let calls = 0;

  await assert.rejects(
    () => fetchWithRetry('https://example.test/missing', 'vocab.txt', {
      fetchImpl: async () => {
        calls += 1;
        return new Response(null, { status: 404 });
      },
      sleep: async (ms) => { waits.push(ms); },
    }),
    /Could not fetch pinned model asset vocab\.txt: HTTP 404/,
  );

  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test('fetchWithRetry stops after maxAttempts on repeated HTTP 429 responses', async () => {
  const waits = [];
  let calls = 0;

  await assert.rejects(
    () => fetchWithRetry('https://example.test/limited', 'config.json', {
      fetchImpl: async () => {
        calls += 1;
        return new Response(null, { status: 429 });
      },
      sleep: async (ms) => { waits.push(ms); },
      maxAttempts: 3,
      baseDelayMs: 100,
    }),
    /Could not fetch pinned model asset config\.json: HTTP 429/,
  );

  assert.equal(calls, 3);
  assert.deepEqual(waits, [100, 200]);
});
