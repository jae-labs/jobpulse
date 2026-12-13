import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

// The command palette shortcut must be owned by the always-mounted shell, not by the
// lazily mounted palette itself. This integration test presses Cmd+K against the real App.
const scenario = vi.hoisted(() => ({
  auth: vi.fn(),
  overview: vi.fn(),
  retry: vi.fn(),
  session: { user: { id: 'synthetic-owner', email: 'owner@example.invalid' } },
}));

vi.mock('./hooks/use-auth-session', () => ({ useAuthSession: scenario.auth }));

vi.mock('./hooks/use-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hooks/use-queries')>();
  return {
    ...actual,
    useOverviewMetricsQuery: scenario.overview,
    useProfileQuery: () => ({ data: undefined, isLoading: false, error: null }),
    useUpdateJobStatusMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useSaveProfileMutation: () => ({ mutateAsync: vi.fn() }),
    useDeleteAccountMutation: () => ({ mutateAsync: vi.fn() }),
    useJobsPageQuery: () => ({ data: undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
    useInvitationsQuery: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn(), hasNextPage: false, fetchNextPage: vi.fn(), isFetchingNextPage: false }),
    useCreateInvitationMutation: () => ({ mutateAsync: vi.fn() }),
    useDeleteInvitationMutation: () => ({ mutateAsync: vi.fn() }),
  };
});

vi.mock('./components/dashboard/OverviewView', () => ({ OverviewView: () => null }));
vi.mock('./components/jobs/JobsView', () => ({ JobsView: () => null }));
vi.mock('./components/tax/TaxCalculatorView', () => ({ TaxCalculatorView: () => null }));
vi.mock('./components/privacy/PrivacyView', () => ({ PrivacyView: () => null }));
vi.mock('./components/profile/ProfileView', () => ({ ProfileView: () => null }));
vi.mock('./components/dashboard/ScoringProgress', () => ({ ScoringProgress: () => null }));

function renderApp(path = '/overview') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('command palette global shortcut', () => {
  beforeEach(() => {
    scenario.auth.mockReturnValue({ session: scenario.session, isAuthorized: true, authError: null, isAuthChecking: false });
    scenario.overview.mockReturnValue({ data: undefined, isLoading: false, error: null, refetch: scenario.retry });
    scenario.retry.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('opens the palette with Cmd+K and closes it again', async () => {
    renderApp();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the palette with Ctrl+K', async () => {
    renderApp();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});

describe('app shell route and load states', () => {
  beforeEach(() => {
    scenario.auth.mockReturnValue({ session: scenario.session, isAuthorized: true, authError: null, isAuthChecking: false });
    scenario.overview.mockReturnValue({ data: undefined, isLoading: false, error: null, refetch: scenario.retry });
    scenario.retry.mockReset();
  });

  it('handles an unknown route and supports numeric keyboard navigation', async () => {
    renderApp('/unknown-example-route');
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: '2' });
    expect(await screen.findByRole('heading', { name: 'Opportunities', level: 1 })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '3' });
    expect(await screen.findByRole('heading', { name: 'Tax Calculator', level: 1 })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '1' });
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeInTheDocument();
    expect(document.title).toBe('Overview | JobPulse');
  });

  it('shows progress while checking authentication instead of mounting workspace navigation', () => {
    scenario.auth.mockReturnValue({ session: null, isAuthorized: false, authError: null, isAuthChecking: true });
    renderApp();

    expect(screen.getByText(/verifying/i)).toBeInTheDocument();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });

  it('lets the user retry a failed overview request or dismiss its alert', () => {
    scenario.overview.mockReturnValue({ data: undefined, isLoading: false, error: new Error('Example failure'), refetch: scenario.retry });
    renderApp();

    expect(screen.getByRole('alert')).toHaveTextContent("Network error");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(scenario.retry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
