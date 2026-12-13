import { consumeInvitationParameters } from '../../lib/invitation-context';
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { LoginView } from './LoginView';
import { supabase } from '../../lib/supabase';

vi.mock('../../lib/logger', () => ({ reportError: vi.fn() }));

// Mock supabase client
vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

describe('LoginView', () => {
  it('renders login heading and Google sign-in button', () => {
    consumeInvitationParameters();
    render(<LoginView />);
    expect(screen.getByText('Log in to JobPulse')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeInTheDocument();
  });

  it('triggers signInWithOAuth when clicking the continue button', async () => {
    const { supabase } = await import('../../lib/supabase');
    consumeInvitationParameters();
    render(<LoginView />);

    const button = screen.getByRole('button', { name: /continue with google/i });
    fireEvent.click(button);

    expect(supabase?.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: expect.objectContaining({
        queryParams: expect.objectContaining({ prompt: 'select_account' }),
      }),
    });
  });

  it('prevents duplicate sign-in while connecting and re-enables it after a provider failure', async () => {
    consumeInvitationParameters();
    const signIn = vi.mocked(supabase!.auth.signInWithOAuth);
    signIn.mockClear();
    let failSignIn: (error: Error) => void = () => { throw new Error('No sign-in request'); };
    signIn.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      failSignIn = reject;
    }));
    const onSignInError = vi.fn();
    render(<LoginView onSignInError={onSignInError} />);

    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
    const pending = screen.getByRole('button', { name: /connecting/i });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(signIn).toHaveBeenCalledTimes(1);

    await act(async () => { failSignIn(new Error('Synthetic Google connection failed')); });
    expect(screen.getByText('Synthetic Google connection failed')).toBeVisible();
    expect(onSignInError).toHaveBeenCalledExactlyOnceWith('Synthetic Google connection failed');

    const retry = screen.getByRole('button', { name: /continue with google/i });
    expect(retry).toBeEnabled();
    await act(async () => { fireEvent.click(retry); });
    expect(screen.queryByText('Synthetic Google connection failed')).not.toBeInTheDocument();
    expect(signIn).toHaveBeenCalledTimes(2);
  });

  it('renders the invitation banner while clearing sensitive URL parameters', () => {
    window.history.replaceState({}, '', '/?invite=token123&email=invited%40example.com');
    consumeInvitationParameters();
    render(<LoginView />);
    expect(screen.getByText(/You've been invited to JobPulse!/i)).toBeInTheDocument();
    expect(screen.getByText('invited@example.com')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });
});
