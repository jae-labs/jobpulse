import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { Job } from './types/job';

const example: Job = {
  id: 21,
  title: 'Example opportunity',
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

const remote = vi.hoisted(() => ({ byId: vi.fn(), updateStatus: vi.fn(), retry: vi.fn() }));

vi.mock('./hooks/use-auth-session', () => ({
  useAuthSession: () => ({
    session: { user: { id: 'details-example', email: 'account@example.invalid' } },
    isAuthorized: true,
    authError: null,
    isAuthChecking: false,
  }),
}));

vi.mock('./hooks/use-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('./hooks/use-queries')>(),
  useOverviewMetricsQuery: () => ({ data: undefined, error: null, isLoading: false, refetch: vi.fn() }),
  useJobsInfiniteQuery: () => ({ data: { pages: [{ items: [example], total: 1 }] }, isLoading: false }),
  useJobByIdQuery: remote.byId,
  useUpdateJobStatusMutation: () => ({ mutateAsync: remote.updateStatus, isPending: false }),
}));

function renderRoutes(path = '/opportunities?job=21&status=all&match=75') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('opportunity details through the app shell', () => {
  beforeEach(() => {
    remote.byId.mockReset().mockReturnValue({ data: undefined, isLoading: false, isError: false });
    remote.updateStatus.mockReset();
    remote.retry.mockReset();
  });

  it('preserves the job and filters when minimizing, then removes only the job from the URL when closing', async () => {
    const router = renderRoutes();
    expect(await screen.findByText('Example opportunity')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Expand to full screen' }));

    const dialog = within(await screen.findByRole('dialog', { name: 'Opportunity details' }));
    expect(dialog.getByText('Example opportunity')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Exit full screen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(new URLSearchParams(router.state.location.search).get('job')).toBe('21');
    expect(screen.getByRole('slider', { name: 'Min Match' })).toHaveValue('75');

    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    await waitFor(() => expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ status: 'all', match: '75' }));
  });

  it('does not show a status change after a failed save and lets the user dismiss the warning', async () => {
    remote.updateStatus.mockRejectedValueOnce(new Error('Example temporary error'));
    renderRoutes();

    const buttons = within(await screen.findByRole('group', { name: 'Job status selection' }));
    expect(buttons.getByRole('button', { name: /New/, pressed: true })).toBeVisible();
    fireEvent.click(buttons.getByRole('button', { name: /Applied/, pressed: false }));

    expect(await screen.findByText('Failed to save status update: Network error')).toBeVisible();
    expect(remote.updateStatus).toHaveBeenCalledExactlyOnceWith({ job: example, status: 'applied' });
    expect(buttons.getByRole('button', { name: /New/, pressed: true })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Failed to save status update: Network error')).not.toBeInTheDocument();
  });

  it('shows a linked-opportunity fetch failure, retries that lookup, and preserves filters', async () => {
    remote.byId.mockImplementation((id?: number) => ({
      data: undefined, isLoading: false, isError: id === 99, refetch: remote.retry,
    }));
    const router = renderRoutes('/opportunities?match=75&job=99');

    const error = within(await screen.findByRole('alert'));
    expect(error.getByText('Unable to load data.')).toBeVisible();
    fireEvent.click(error.getByRole('button', { name: 'Try again' }));
    expect(remote.retry).toHaveBeenCalledTimes(1);
    expect(remote.byId).toHaveBeenCalledWith(99, 'details-example', true);
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ match: '75', job: '99' });
  });
});
