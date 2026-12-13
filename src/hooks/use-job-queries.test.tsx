import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useJobByIdQuery,
  useJobMapPreviewQuery,
  useJobMapQuery,
  useJobsInfiniteQuery,
  useJobsPageQuery,
  useOverviewMetricsQuery,
  useScoringPreviewJobsQuery,
} from './use-job-queries';

const api = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: api }));
vi.mock('../lib/user-session', () => ({ getCurrentUserId: async () => 'account-a' }));

const account = 'account-a';
const posting = {
  id: 1, title: 'Platform engineer', company: 'Example', location: 'Dublin',
  url: 'https://example.test/role', source: 'test', last_seen_at: '2026-10-02T00:00:00Z',
  status: 'new', relevance: 20, matched_skills: [], latitude: 0, longitude: 0,
};

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { wrapper };
}

const ok = (data: unknown) => ({ data, error: null });
const abortable = (data: unknown) => ({ abortSignal: vi.fn().mockResolvedValue(ok(data)) });

describe('job data hooks', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('only loads overview metrics when enabled, and returns validated empty aggregates', async () => {
    api.rpc.mockResolvedValue(ok({ total: 0, evaluated: 0, high_fit: 0, counts: {}, locations: [],
      categories: [], relevance_distribution: [], top_skills: [] }));
    const { result, rerender } = renderHook(({ enabled }) => useOverviewMetricsQuery(account, enabled),
      { ...setup(), initialProps: { enabled: false } });

    expect(result.current.fetchStatus).toBe('idle');
    expect(api.rpc).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.data).toMatchObject({ total: 0, categories: [] }));
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith('get_active_overview_metrics');
  });

  it('passes search, sorting, and requested paging to the validated jobs query', async () => {
    api.rpc.mockReturnValue(abortable({ total: 2, items: [posting] }));
    const { result } = renderHook(() => useJobsPageQuery(account, {
      status: 'applied', search: 'platform', limit: 1, offset: 1, sortDir: 'asc',
    }), setup());

    await waitFor(() => expect(result.current.data?.items).toHaveLength(1));
    expect(result.current.data?.items[0]).toMatchObject({ id: 1, title: 'Platform engineer' });
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith('get_jobs_availability_page', expect.objectContaining({
      p_search: 'platform', p_status: 'applied', p_availability: 'all', p_sort_dir: 'asc', p_limit: 1, p_offset: 1,
    }));
  });

  it('fetches the next jobs page by the consumed row count, then stops at the total', async () => {
    api.rpc
      .mockReturnValueOnce(abortable({ total: 2, items: [posting] }))
      .mockReturnValueOnce(abortable({ total: 2, items: [{ ...posting, id: 2 }] }));
    const { result } = renderHook(() => useJobsInfiniteQuery(account), setup());

    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.data?.pages.flatMap(page => page.items.map(job => job.id))).toEqual([1, 2]));
    expect(result.current.hasNextPage).toBe(false);
    expect(api.rpc.mock.calls.map(([, args]) => [args.p_limit, args.p_offset])).toEqual([[40, 0], [40, 1]]);
  });

  it('uses the viewport and availability settings for the map request', async () => {
    api.rpc.mockReturnValue(abortable({ total: 0, mapped: 0, in_view: 0, truncated: false, pins: [] }));
    const bounds = [-7, 53, -6, 54];
    const { result } = renderHook(() => useJobMapQuery(account, { availability: 'closed', search: 'platform' }, bounds, 9), setup());

    await waitFor(() => expect(result.current.data?.pins).toEqual([]));
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith('get_job_availability_map', expect.objectContaining({
      p_bounds: bounds, p_zoom: 9, p_availability: 'closed', p_search: 'platform',
    }));
  });

  it('keeps map previews in selected order rather than database response order', async () => {
    const rows = [{ id: 1, title: 'First' }, { id: 2, title: 'Second' }];
    const lookup = vi.fn().mockReturnValue(abortable(rows));
    api.from.mockReturnValue({ select: () => ({ in: lookup }) });
    const { result } = renderHook(() => useJobMapPreviewQuery(account, [2, 1, 3]), setup());

    await waitFor(() => expect(result.current.data).toEqual([rows[1], rows[0]]));
    expect(lookup).toHaveBeenCalledExactlyOnceWith('id', [2, 1, 3]);
  });

  it('keeps saved state distinct from availability when reading a job detail', async () => {
    const employer = { id: 2, name: 'Example', metadata_source: 'verified', sector: 'Software', size: null, website: null,
      employer_offices: [{ place_id: 'office-1', name: 'Main office', address: 'Example street', city: 'Dublin', country_code: 'IE' }] };
    const tables: Record<string, unknown> = {
      jobs: { ...posting, employers: employer, availability_status: 'closed', coordinate_source: 'posting' },
      user_job_statuses: { status: 'interested', is_saved: false },
      user_job_evaluations: { relevance: 0, matched_skills: ['TypeScript'] },
      user_profiles: null,
    };
    api.from.mockImplementation(table => {
      const row = { eq: () => row, maybeSingle: async () => ok(tables[table]) };
      return { select: () => row };
    });
    const { result } = renderHook(() => useJobByIdQuery(1, account), setup());

    await waitFor(() => expect(result.current.data).toMatchObject({
      status: 'new', is_saved: true, availability_status: 'closed', latitude: 0, longitude: 0,
      sector: 'Software', employer: { offices: [{ place_id: 'office-1', city: 'Dublin' }] },
      matched_skills: ['TypeScript'],
    }));
  });

  it('ignores a scoring evaluation with no joined job', async () => {
    const range = vi.fn().mockResolvedValue(ok([
      { jobs: null, relevance: 100 },
      { jobs: { ...posting, availability_status: 'unknown', last_seen_at: null }, relevance: 80, matched_skills: ['SQL'] },
    ]));
    const query = { eq: vi.fn(() => query), order: vi.fn(() => query), range };
    api.from.mockReturnValue({ select: () => query });
    const { result } = renderHook(() => useScoringPreviewJobsQuery(account), setup());

    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data?.[0]).toMatchObject({
      id: 1, availability_status: 'unverified', relevance: 80, matched_skills: ['SQL'], last_seen_at: '',
    });
    expect(query.eq).toHaveBeenCalledExactlyOnceWith('user_id', account);
    expect(range).toHaveBeenCalledExactlyOnceWith(0, 499);
  });
});
