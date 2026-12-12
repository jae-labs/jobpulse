import { createContext, useContext } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { DEFAULT_PROFILE } from './lib/defaultProfile';
import type { Profile } from './types/job';

const scenario = vi.hoisted(() => ({ profile: vi.fn(), save: vi.fn() }));

vi.mock('./hooks/useAuthSession', () => ({
  useAuthSession: () => {
    const owner = useContext(AccountContext);
    return {
      session: { user: { id: owner, email: `${owner}@example.invalid` } },
      isAuthorized: true,
      authError: null,
      isAuthChecking: false,
    };
  },
}));
vi.mock('./hooks/useQueries', async (importOriginal) => ({
  ...await importOriginal<typeof import('./hooks/useQueries')>(),
  useOverviewMetricsQuery: () => ({ isLoading: false, error: null }),
  useProfileQuery: scenario.profile,
  useSaveProfileMutation: (owner: string) => ({
    mutateAsync: (snapshot: Profile) => scenario.save(owner, snapshot),
  }),
}));
vi.mock('./components/dashboard/OverviewView', () => ({ OverviewView: () => null }));
vi.mock('./components/dashboard/ScoringProgress', () => ({ ScoringProgress: () => null }));

const ownerA = 'synthetic-owner-a';
const ownerB = 'synthetic-owner-b';

const AccountContext = createContext(ownerA);

function setup() {
  const persisted = new Map<string, Profile>([
    [ownerA, { ...DEFAULT_PROFILE, first_name: 'Initial A', current_role: 'Original A' }],
    [ownerB, { ...DEFAULT_PROFILE, first_name: 'Initial B', current_role: 'Original B' }],
  ]);
  let finishFirst!: () => void;
  const first = new Promise<void>((resolve) => { finishFirst = resolve; });
  scenario.profile.mockImplementation((owner: string) => ({
    data: persisted.get(owner), isLoading: false, error: null,
  }));
  scenario.save.mockImplementation(async (owner: string, snapshot: Profile) => {
    persisted.set(owner, snapshot);
    if (snapshot.current_role === 'First accepted role') await first;
    return { success: true };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: ['/profile'] });
  const tree = (owner = ownerA) => (
    <AccountContext.Provider value={owner}>
      <QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>
    </AccountContext.Provider>
  );
  return { ...render(tree()), tree, router, persisted, finishFirst };
}

describe('profile autosave across routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => { vi.useRealTimers(); });

  async function startPendingSave() {
    const view = setup();
    const role = await screen.findByDisplayValue('Original A');
    vi.useFakeTimers();
    fireEvent.change(role, { target: { value: 'First accepted role' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(view.persisted.get(ownerA)?.current_role).toBe('First accepted role');
    return { ...view, role };
  }

  it('keeps unsent fields when reopening Profile and never writes an older role last', async () => {
    const { router, role, persisted, finishFirst } = await startPendingSave();
    fireEvent.change(role, { target: { value: 'Earlier draft' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'First Name' }), { target: { value: 'Unsent A' } });
    await act(async () => { await router.navigate('/overview'); });
    expect(screen.queryByRole('textbox', { name: 'First Name' })).not.toBeInTheDocument();
    await act(async () => { await router.navigate('/profile'); });

    const reopenedRole = screen.getByDisplayValue('Earlier draft');
    expect(screen.getByRole('textbox', { name: 'First Name' })).toHaveValue('Unsent A');
    fireEvent.change(reopenedRole, { target: { value: 'Most recent draft' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(scenario.save).toHaveBeenCalledTimes(1);

    await act(async () => { finishFirst(); });
    expect(persisted.get(ownerA)).toMatchObject({
      current_role: 'Most recent draft',
      first_name: 'Unsent A',
    });
  });

  it.each(['rejects', 'reports failure'])('retains the unsaved draft across navigation when a save %s', async (failure) => {
    const { router, persisted } = setup();
    const firstName = await screen.findByRole('textbox', { name: 'First Name' });
    vi.useFakeTimers();
    scenario.save.mockImplementationOnce(async () => {
      if (failure === 'rejects') throw new Error('Synthetic save failure');
      return { success: false };
    });

    fireEvent.change(firstName, { target: { value: 'Unsent A' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(screen.getByText('Failed to auto-save your profile.')).toBeVisible();
    expect(persisted.get(ownerA)?.first_name).toBe('Initial A');

    await act(async () => { await router.navigate('/overview'); });
    await act(async () => { await router.navigate('/profile'); });
    expect(screen.getByRole('textbox', { name: 'First Name' })).toHaveValue('Unsent A');

    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(scenario.save).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByDisplayValue('Original A'), { target: { value: 'Retried role A' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(scenario.save).toHaveBeenCalledTimes(2);
    expect(persisted.get(ownerA)).toMatchObject({
      first_name: 'Unsent A',
      current_role: 'Retried role A',
    });
  });

  it('never sends a buffered draft after switching to another account', async () => {
    const { tree, rerender, role, persisted, finishFirst } = await startPendingSave();
    fireEvent.change(role, { target: { value: 'Unsent role A' } });

    rerender(tree(ownerB));
    expect(screen.queryByDisplayValue('Unsent role A')).not.toBeInTheDocument();
    const roleB = screen.getByDisplayValue('Original B');
    fireEvent.change(roleB, { target: { value: 'Saved role B' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(persisted.get(ownerB)).toMatchObject({ first_name: 'Initial B', current_role: 'Saved role B' });

    await act(async () => { finishFirst(); });
    expect(scenario.save.mock.calls.map(([owner, profile]) => [owner, profile.current_role])).toEqual([
      [ownerA, 'First accepted role'],
      [ownerB, 'Saved role B'],
    ]);
    expect(persisted.get(ownerA)?.current_role).toBe('First accepted role');
  });
});
