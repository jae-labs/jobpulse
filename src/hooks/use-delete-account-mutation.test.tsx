import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeleteAccountMutation } from './use-account-mutations';

const { getAccountClient, invoke } = vi.hoisted(() => ({ getAccountClient: vi.fn(), invoke: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: {}, getAccountClient }));

function Wrapper({ children }: PropsWithChildren) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const owner = 'synthetic-current-user';
const confirmation = 'owner@example.invalid';

describe('account-deletion mutation', () => {
  beforeEach(() => {
    invoke.mockReset();
    getAccountClient.mockReset().mockResolvedValue({ functions: { invoke } });
  });

  it('does not request deletion without an active account', async () => {
    const { result } = renderHook(() => useDeleteAccountMutation(), { wrapper: Wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(confirmation)).rejects.toThrow('Active user session required');
    });

    expect(getAccountClient).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('uses the initiating account and only completes on explicit server success', async () => {
    invoke.mockResolvedValueOnce({ data: { success: false }, error: null })
      .mockResolvedValueOnce({ data: { success: true }, error: null });
    const { result } = renderHook(() => useDeleteAccountMutation(owner), { wrapper: Wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(confirmation)).rejects.toThrow('Account deletion failed');
      await expect(result.current.mutateAsync(confirmation)).resolves.toBeUndefined();
    });

    expect(getAccountClient.mock.calls).toEqual([[owner], [owner]]);
    expect(invoke.mock.calls).toEqual([
      ['delete-account', { body: { confirmation } }],
      ['delete-account', { body: { confirmation } }],
    ]);
  });
});
