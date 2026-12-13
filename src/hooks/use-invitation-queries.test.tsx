import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../lib/query-keys';
import { useCreateInvitationMutation, useDeleteInvitationMutation, useInvitationsQuery } from './use-invitation-queries';

const account = 'synthetic-inviter';
const email = 'invitee@example.invalid';
const db = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  rpc: vi.fn(),
  getAccountClient: vi.fn(),
  getCurrentUserId: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: db.from },
  getAccountClient: db.getAccountClient,
}));
vi.mock('../lib/user-session', () => ({ getCurrentUserId: db.getCurrentUserId }));

function createHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

const invitation = { id: 1, email, role: 'member', status: 'pending', invite_code: null, created_at: null, accepted_at: null, invited_by: account };

describe('invitation queries', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.from.mockReturnValue(db);
    db.select.mockReturnValue(db);
    db.eq.mockReturnValue(db);
    db.order.mockReturnValue(db);
    db.getAccountClient.mockResolvedValue({ rpc: db.rpc });
    db.getCurrentUserId.mockResolvedValue(account);
  });

  it('scopes invitations to the active inviter and flattens the next page into the result', async () => {
    const firstPage = Array.from({ length: 100 }, (_, i) => ({ ...invitation, id: 101 - i }));
    const lastPage = [invitation];
    db.range.mockResolvedValueOnce({ data: firstPage, error: null }).mockResolvedValueOnce({ data: lastPage, error: null });
    const { wrapper } = createHarness();
    const { result } = renderHook(() => useInvitationsQuery(account), { wrapper });

    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.data).toEqual([...firstPage, ...lastPage]));
    expect(result.current.hasNextPage).toBe(false);
    expect(db.from).toHaveBeenCalledWith('authorized_users');
    expect(db.eq.mock.calls).toEqual([['invited_by', account], ['invited_by', account]]);
    expect(db.order).toHaveBeenCalledWith('id', { ascending: false });
    expect(db.range.mock.calls).toEqual([[0, 99], [100, 199]]);
  });

  it('does not request invitations when disabled', () => {
    const { wrapper } = createHarness();
    const { result } = renderHook(() => useInvitationsQuery(account, false), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    expect(db.from).not.toHaveBeenCalled();
  });

  it('propagates the error from a failed invitation list', async () => {
    const error = new Error('Example invitation list failure');
    db.range.mockResolvedValueOnce({ data: null, error });
    const { wrapper } = createHarness();
    const { result } = renderHook(() => useInvitationsQuery(account), { wrapper });
    await waitFor(() => expect(result.current.error).toBe(error));
  });

  it('creates an invitation and invalidates only the inviter cache', async () => {
    const { client, wrapper } = createHarness();
    const mine = queryKeys.invitations(account);
    const other = queryKeys.invitations('synthetic-other');
    client.setQueryData(mine, []);
    client.setQueryData(other, []);
    const response = { success: true, id: 1, email, role: 'member', invite_code: 'example-code' };
    db.rpc.mockResolvedValueOnce({ data: response, error: null });
    const { result } = renderHook(() => useCreateInvitationMutation(account), { wrapper });

    await act(async () => { expect(await result.current.mutateAsync({ email })).toEqual(response); });
    expect(db.getAccountClient).toHaveBeenCalledExactlyOnceWith(account);
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith('create_invitation', { target_email: email });
    expect(client.getQueryState(mine)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  });

  it('invalidates after removal but leaves cached invitations unchanged on a failed removal', async () => {
    const { client, wrapper } = createHarness();
    const key = queryKeys.invitations(account);
    client.setQueryData(key, [invitation]);
    const error = new Error('Example removal failure');
    db.rpc.mockResolvedValueOnce({ data: null, error }).mockResolvedValueOnce({ data: true, error: null });
    const { result } = renderHook(() => useDeleteInvitationMutation(account), { wrapper });

    await act(async () => { await expect(result.current.mutateAsync(invitation.id)).rejects.toBe(error); });
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    await act(async () => { expect(await result.current.mutateAsync(invitation.id)).toBe(true); });
    expect(db.rpc.mock.calls).toEqual([
      ['delete_invitation', { invitation_id: invitation.id }],
      ['delete_invitation', { invitation_id: invitation.id }],
    ]);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
});
