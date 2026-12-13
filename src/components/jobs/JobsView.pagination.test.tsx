import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Job } from '../../types/job';
import { JobsView } from './JobsView';

type TestPage = { items: Job[]; total: number; hasMore: boolean };
const loadPage = vi.hoisted(() => vi.fn<(page: number) => Promise<TestPage>>());

vi.mock('../../hooks/use-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../hooks/use-queries')>(),
  useJobsInfiniteQuery: () => useInfiniteQuery({
    queryKey: ['example-job-pages'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => loadPage(pageParam),
    getNextPageParam: (last, pages) => last.hasMore ? pages.length : undefined,
    retry: false,
  }),
}));

const first: Job = {
  id: 21,
  title: 'First example opportunity',
  company: 'Example company',
  location: 'Example location',
  employment_type: 'Full time',
  status: 'new',
  relevance: 84,
  salary_text: null,
  matched_skills: [],
  url: 'https://example.invalid/job',
  source: 'Example',
  last_seen_at: '2026-01-01',
};
const second = { ...first, id: 22, title: 'Second example opportunity' };

function Page() {
  const [selected, select] = useState<Job | null>(null);
  return <JobsView userId="pagination-example" selectedJob={selected} onSelectJob={select} />;
}

describe('virtualized opportunity pagination', () => {
  afterEach(() => {
    loadPage.mockReset();
    vi.restoreAllMocks();
  });

  it('disables Load more during the request, keeps the first result and opens the returned card', async () => {
    // JSDOM does not lay out elements. Give the real virtualizer a viewport
    // while retaining its normal measurements, rows, and paging controls.
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(720);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390);
    const matchMedia = window.matchMedia;
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      ...matchMedia(query), matches: query === '(max-width: 1023px)',
    }));

    let resolvePage: (page: TestPage) => void = () => { throw new Error('Second page did not start'); };
    loadPage.mockResolvedValueOnce({ items: [first], total: 2, hasMore: true })
      .mockImplementationOnce(() => new Promise((resolve) => { resolvePage = resolve; }));
    const client = new QueryClient();
    const router = createMemoryRouter([{ path: '*', element: <Page /> }], { initialEntries: ['/opportunities'] });
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);

    const pagination = await screen.findByRole('button', { name: /Load 40 more opportunities/ });
    expect(screen.getByRole('heading', { name: first.title })).toBeVisible();
    fireEvent.click(pagination);
    await waitFor(() => expect(pagination).toBeDisabled());
    fireEvent.click(pagination);
    expect(loadPage.mock.calls).toEqual([[0], [1]]);

    await act(async () => { resolvePage({ items: [second], total: 2, hasMore: false }); });
    const newCard = await screen.findByRole('button', { name: new RegExp(second.title) });
    expect(screen.getByRole('heading', { name: first.title })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Load 40 more opportunities/ })).not.toBeInTheDocument();

    fireEvent.click(newCard);
    expect(within(await screen.findByRole('dialog', { name: 'Opportunity details' })).getByText(second.title)).toBeVisible();
    expect(new URLSearchParams(router.state.location.search).get('job')).toBe('22');
  });
});
