import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { DEFAULT_PROFILE } from './lib/default-profile';
import { queryClient } from './lib/query-client';

const account = vi.hoisted(() => ({
  email: 'account@example.invalid',
  id: 'account-example',
  signOut: vi.fn(),
  saveProfile: vi.fn(),
  deleteAccount: vi.fn(),
}));

vi.mock('./hooks/use-auth-session', () => ({
  useAuthSession: () => ({
    session: { user: { id: account.id, email: account.email } },
    isAuthorized: true,
    authError: null,
    isAuthChecking: false,
  }),
}));
vi.mock('./lib/supabase', async (importOriginal) => ({
  ...await importOriginal<typeof import('./lib/supabase')>(),
  supabase: { auth: { signOut: account.signOut } },
}));
vi.mock('./hooks/use-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('./hooks/use-queries')>(),
  useOverviewMetricsQuery: () => ({ data: undefined, error: null, isLoading: false, refetch: vi.fn() }),
  useProfileQuery: () => ({ data: DEFAULT_PROFILE, isLoading: false, error: null }),
  useUserCvsQuery: () => ({ data: [], isLoading: false }),
  useUserCoverLettersQuery: () => ({ data: [], isLoading: false }),
  useScoringStateQuery: () => ({ data: undefined, isError: false, refetch: vi.fn() }),
  useSaveProfileMutation: () => ({ mutateAsync: account.saveProfile }),
  useDeleteAccountMutation: () => ({ mutateAsync: account.deleteAccount }),
}));

function renderRoutes(path = '/tax-calculator') {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

function openAccountMenu() {
  const button = screen.getByRole('button', { name: /^Account settings/ });
  fireEvent.click(button);
  return button;
}

const cachedAccountData = ['example-account-data'];

describe('account actions through the app shell', () => {
  beforeEach(() => {
    account.signOut.mockReset().mockResolvedValue({ error: null });
    account.saveProfile.mockReset();
    account.deleteAccount.mockReset();
    queryClient.setQueryData(cachedAccountData, { example: true });
  });
  afterEach(() => queryClient.clear());

  it('navigates through Account settings and lets a failed profile autosave recover', async () => {
    account.saveProfile.mockRejectedValueOnce(new Error('Example temporary failure')).mockResolvedValueOnce({ success: true });
    const router = renderRoutes();
    const menuButton = openAccountMenu();
    fireEvent.click(within(screen.getByRole('group', { name: 'Account settings' })).getByRole('button', { name: 'Profile' }));

    const input = await screen.findByLabelText('First Name');
    expect(router.state.location.pathname).toBe('/profile');
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(input, { target: { value: 'Example first edit' } });
    expect(await screen.findByText('Failed to auto-save your profile.')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Example retry' } });
    expect(await screen.findByText('Saved', { exact: true })).toBeVisible();
    expect(account.saveProfile).toHaveBeenCalledTimes(2);
    expect(account.saveProfile).toHaveBeenLastCalledWith(expect.objectContaining({ first_name: 'Example retry' }));
    expect(screen.queryByText('Failed to auto-save your profile.')).not.toBeInTheDocument();
  });

  it('clears cached account data when signing out from the account menu', async () => {
    renderRoutes();
    openAccountMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));

    await waitFor(() => expect(account.signOut).toHaveBeenCalledExactlyOnceWith());
    expect(queryClient.getQueryData(cachedAccountData)).toBeUndefined();
  });

  it('retains the session after a failed deletion and clears it only when deletion succeeds', async () => {
    account.deleteAccount.mockRejectedValueOnce(new Error('Example temporary failure')).mockResolvedValueOnce(true);
    const router = renderRoutes();
    openAccountMenu();
    fireEvent.click(within(screen.getByRole('group', { name: 'Security' })).getByRole('button', { name: 'Data and privacy' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));

    const dialog = within(await screen.findByRole('dialog'));
    const submit = dialog.getByRole('button', { name: 'Delete account' });
    expect(router.state.location.pathname).toBe('/privacy');
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: account.email } });
    fireEvent.click(submit);
    await dialog.findByRole('alert');
    expect(account.signOut).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(cachedAccountData)).toEqual({ example: true });

    fireEvent.click(submit);
    await waitFor(() => expect(account.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }));
    expect(account.deleteAccount.mock.calls).toEqual([[account.email], [account.email]]);
    expect(queryClient.getQueryData(cachedAccountData)).toBeUndefined();
  });
});
