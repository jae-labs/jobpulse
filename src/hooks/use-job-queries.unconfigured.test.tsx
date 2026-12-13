import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useJobsPageQuery, useOverviewMetricsQuery, useScoringPreviewJobsQuery } from './use-job-queries';

vi.mock('../lib/supabase', () => ({ supabase: null }));
vi.mock('../lib/user-session', () => ({ getCurrentUserId: async () => 'account-a' }));

describe('jobs hooks without a configured service', () => {
  it.each([
    ['overview metrics', useOverviewMetricsQuery],
    ['jobs search', useJobsPageQuery],
    ['scoring preview', useScoringPreviewJobsQuery],
  ] as const)('reports a configuration error when %s is explicitly refreshed', async (_label, useQuery) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useQuery('account-a'), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    await act(async () => {
      const refreshed = await result.current.refetch();
      expect(refreshed.error?.message).toContain('Supabase is not initialized');
    });
  });
});
