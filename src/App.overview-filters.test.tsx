import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import App from './App';
import type { Job, OverviewMetrics } from './types/job';

const example: Job = {
  id: 21,
  title: 'Example opportunity',
  company: 'Example company',
  location: 'Example location',
  employment_type: 'Full time',
  status: 'applied',
  relevance: 84,
  salary_text: null,
  matched_skills: [],
  url: 'https://example.invalid/job',
  source: 'Example',
  last_seen_at: '2026-01-01',
};

const metrics: OverviewMetrics = {
  companies: 1,
  total: 1,
  high_fit: 1,
  evaluated: 1,
  counts: { applied: 1, new: 0 },
  stage_averages: { applied: 84 },
  categories: [{ name: 'Example category', value: 1, avgMatch: 84 }],
  top_skills: [{ skill: 'Example skill', count: 1, percentage: 100 }],
  locations: [],
  relevance_distribution: [],
};

vi.mock('./hooks/use-auth-session', () => ({
  useAuthSession: () => ({
    session: { user: { id: 'routing-example', email: 'account@example.invalid' } },
    isAuthorized: true,
    authError: null,
    isAuthChecking: false,
  }),
}));

vi.mock('./hooks/use-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('./hooks/use-queries')>(),
  useOverviewMetricsQuery: () => ({ data: metrics, error: null, isLoading: false, refetch: vi.fn() }),
  useJobsInfiniteQuery: () => ({ data: { pages: [{ items: [example], total: 1 }] }, isLoading: false }),
}));

function renderRoutes() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: ['/overview'] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Overview to Opportunities', () => {
  it('carries the high-fit threshold into Opportunities and clears it on reset', async () => {
    const router = renderRoutes();
    fireEvent.click(await screen.findByRole('button', { name: /^≥75% Match/ }));

    const slider = await screen.findByRole('slider', { name: 'Min Match' });
    expect(slider).toHaveValue('75');
    expect(router.state.location.pathname).toBe('/opportunities');
    expect(router.state.location.search).toBe('?match=75');

    fireEvent.click(screen.getByRole('button', { name: 'Reset All Filters' }));
    expect(slider).toHaveValue('0');
    expect(new URLSearchParams(router.state.location.search).get('match')).toBe('0');
    expect(screen.queryByRole('button', { name: 'Reset All Filters' })).not.toBeInTheDocument();
  });

  it('hands off the active pipeline status without carrying filters from the previous visit', async () => {
    const router = renderRoutes();
    fireEvent.click(await screen.findByRole('button', { name: /^≥75% Match/ }));
    expect(await screen.findByRole('slider', { name: 'Min Match' })).toHaveValue('75');

    await act(async () => { await router.navigate(-1); });
    fireEvent.click(await screen.findByRole('button', { name: /^Active/ }));

    expect(await screen.findByRole('button', { name: /^Applied\s*1$/, pressed: true })).toBeVisible();
    expect(screen.getByRole('slider', { name: 'Min Match' })).toHaveValue('0');
    await waitFor(() => expect(router.state.location.search).toBe('?status=applied'));
    expect(router.state.location.pathname).toBe('/opportunities');
  });
  it('carries a selected category into the real Opportunities sector filter', async () => {
    const router = renderRoutes();
    fireEvent.click(await screen.findByTitle('Example category'));

    expect(await screen.findByRole('combobox', { name: 'All Sectors' })).toHaveValue('Example category');
    expect(router.state.location.pathname).toBe('/opportunities');
    expect(new URLSearchParams(router.state.location.search).get('sector')).toBe('Example category');
  });
});
