import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const useAuth = vi.hoisted(() => vi.fn());
vi.mock('./hooks/use-auth-session', () => ({ useAuthSession: useAuth }));

const first = { id: 'shell-example-first', email: 'first@example.invalid' };
const second = { id: 'shell-example-second', email: 'second@example.invalid' };

function setSession(user: typeof first | null, isAuthorized: boolean, authError: string | null = null) {
  useAuth.mockReturnValue({ session: user ? { user } : null, isAuthorized, authError, isAuthChecking: false });
}

function renderWorkspace(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const workspace = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(workspace());
  return { refreshSession: () => view.rerender(workspace()) };
}

afterEach(() => useAuth.mockReset());

describe('App workspace session', () => {
  it('shows sign-in instead of profile or workspace navigation for a signed-out visitor', () => {
    setSession(null, false);
    renderWorkspace('/profile');

    expect(screen.getByText('Log in to JobPulse')).toBeVisible();
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeVisible();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('First Name')).not.toBeInTheDocument();
  });

  it('shows the verification message rather than the member directory while unverified', () => {
    setSession(first, false, 'Example temporary verification failure');
    renderWorkspace('/members');

    expect(screen.getByText('Access Restricted')).toBeVisible();
    expect(screen.getByText('Unable to verify access')).toBeVisible();
    expect(screen.getByText(first.email)).toBeVisible();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Invitations and members' })).not.toBeInTheDocument();
  });

  it('drops a pending privacy confirmation when switching accounts', async () => {
    setSession(first, true);
    const workspace = renderWorkspace('/privacy');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));

    const firstDialog = within(await screen.findByRole('dialog'));
    const firstConfirmation = firstDialog.getByRole('textbox');
    expect(firstConfirmation).toHaveAccessibleName(`Enter ${first.email} to confirm`);
    fireEvent.change(firstConfirmation, { target: { value: first.email } });
    expect(firstDialog.getByRole('button', { name: 'Delete account' })).toBeEnabled();

    // Do not submit a delete request. Change only the synthetic session.
    setSession(second, true);
    workspace.refreshSession();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    const secondDialog = within(await screen.findByRole('dialog'));
    const secondConfirmation = secondDialog.getByRole('textbox');
    expect(secondConfirmation).toHaveAccessibleName(`Enter ${second.email} to confirm`);
    expect(secondConfirmation).toHaveValue('');
    expect(secondDialog.getByRole('button', { name: 'Delete account' })).toBeDisabled();
  });
});
