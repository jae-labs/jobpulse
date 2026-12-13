import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../lib/query-keys';
import { useScoringStateQuery } from './use-scoring-queries';

const account = 'scoring-example';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('../lib/user-session', () => ({ getCurrentUserId: () => Promise.resolve('scoring-example') }));

function createHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

describe('useScoringStateQuery', () => {
  beforeEach(() => rpc.mockReset());

  it('normalizes progress and refreshes the active account’s scoring-dependent views', async () => {
    const { client, wrapper } = createHarness();
    const activeKeys = [
      queryKeys.jobsPage(account),
      queryKeys.jobMap(account),
      queryKeys.jobsSearchPage(account),
      queryKeys.overviewMetrics(account),
      queryKeys.scoringPreviewJobs(account),
      queryKeys.jobById(1, account),
    ];
    const unrelated = queryKeys.jobById(1, 'other-example');
    [...activeKeys, unrelated].forEach((key) => client.setQueryData(key, []));

    rpc.mockResolvedValueOnce({ data: { scoring_state: 'complete', completed_jobs: 4, total_jobs: 4, completed_revision: 3 }, error: null });
    const { result } = renderHook(() => useScoringStateQuery(account), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual({ state: 'complete', completed: 4, total: 4, revision: '3' }));
    await waitFor(() => activeKeys.forEach((key) => expect(client.getQueryState(key)?.isInvalidated).toBe(true)));
    expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('get_profile_embedding_state');
  });

  it('uses pending defaults when optional counters are unavailable', async () => {
    rpc.mockResolvedValueOnce({ data: { completed_revision: 0 }, error: null });
    const { wrapper } = createHarness();
    const { result } = renderHook(() => useScoringStateQuery(account), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual({ state: 'pending', completed: 0, total: 0, revision: '0' }));
  });

  it.each([
    [{ data: [], error: null }, 'Invalid scoring progress'],
    [{ data: null, error: new Error('Example transport error') }, 'Unable to load scoring progress'],
  ])('reports progress errors instead of showing an incorrect result (%#)', async (response, message) => {
    rpc.mockResolvedValueOnce(response);
    const { wrapper } = createHarness();
    const { result } = renderHook(() => useScoringStateQuery(account), { wrapper });
    await waitFor(() => expect(result.current.error?.message).toBe(message));
    expect(result.current.data).toBeUndefined();
  });

  it('accepts an empty progress response without invalidating existing results', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const { client, wrapper } = createHarness();
    const jobs = queryKeys.jobsPage(account);
    client.setQueryData(jobs, []);
    const { result } = renderHook(() => useScoringStateQuery(account), { wrapper });
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(client.getQueryState(jobs)?.isInvalidated).toBe(false);
  });
});
