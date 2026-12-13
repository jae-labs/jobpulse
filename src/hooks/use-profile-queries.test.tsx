import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE } from '../lib/default-profile';
import { queryKeys } from '../lib/query-keys';
import {
  useDeleteCoverLetterMutation,
  useDeleteCvMutation,
  useProfileQuery,
  useSaveAvatarMutation,
  useSaveCoverLetterMutation,
  useSaveCvMutation,
  useSaveProfileMutation,
  useUserCoverLettersQuery,
  useUserCvsQuery,
} from './use-profile-queries';

const api = vi.hoisted(() => ({
  loadUserProfile: vi.fn(),
  saveUserProfile: vi.fn(),
  loadUserCVsMetadata: vi.fn(),
  loadUserCoverLettersMetadata: vi.fn(),
  saveUserCV: vi.fn(),
  saveUserCoverLetter: vi.fn(),
  deleteUserCV: vi.fn(),
  deleteUserCoverLetter: vi.fn(),
  saveUserAvatar: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({ supabase: {} }));
vi.mock('../lib/user-session', () => ({ getCurrentUserId: async () => 'account-a' }));
vi.mock('../lib/user-profile', () => api);

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

const account = 'account-a';

describe('profile queries', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('uses the default profile if the server has no profile and does not fetch disabled queries', async () => {
    api.loadUserProfile.mockResolvedValue(null);
    const { client, wrapper } = setup();
    const { result, rerender, unmount } = renderHook(({ enabled }) => ({
      profile: useProfileQuery(account, enabled),
      cvs: useUserCvsQuery(account, enabled),
      letters: useUserCoverLettersQuery(account, enabled),
    }), { wrapper, initialProps: { enabled: false } });

    expect(result.current.profile.fetchStatus).toBe('idle');
    expect(api.loadUserProfile).not.toHaveBeenCalled();
    expect(api.loadUserCVsMetadata).not.toHaveBeenCalled();
    expect(api.loadUserCoverLettersMetadata).not.toHaveBeenCalled();

    const cv = { id: 1, description: 'First CV' };
    const letter = { id: 2, description: 'First letter' };
    api.loadUserCVsMetadata.mockResolvedValue([cv]);
    api.loadUserCoverLettersMetadata.mockResolvedValue([letter]);
    rerender({ enabled: true });
    await waitFor(() => {
      expect(result.current.profile.data).toEqual(DEFAULT_PROFILE);
      expect(result.current.cvs.data).toEqual([cv]);
      expect(result.current.letters.data).toEqual([letter]);
    });
    unmount();
    client.clear();
  });

  it('updates and invalidates only the active user’s caches when saving a profile', async () => {
    const { client, wrapper } = setup();
    const profile = { ...DEFAULT_PROFILE, name: 'Updated profile' };
    const ownJob = queryKeys.jobById(1, account);
    const otherJob = queryKeys.jobById(1, 'account-b');
    client.setQueryData(ownJob, { id: 1 });
    client.setQueryData(otherJob, { id: 1 });
    const { result, unmount } = renderHook(() => useSaveProfileMutation(account), { wrapper });
    api.saveUserProfile.mockResolvedValue({ success: false });
    await act(async () => { await result.current.mutateAsync(profile); });
    expect(client.getQueryData(queryKeys.profile(account))).toBeUndefined();
    expect(client.getQueryState(ownJob)?.isInvalidated).toBe(false);

    api.saveUserProfile.mockResolvedValue({ success: true });
    await act(async () => { await result.current.mutateAsync(profile); });
    expect(api.saveUserProfile).toHaveBeenLastCalledWith(profile, account);
    expect(client.getQueryData(queryKeys.profile(account))).toEqual(profile);
    expect(client.getQueryState(ownJob)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherJob)?.isInvalidated).toBe(false);
    unmount();
    client.clear();
  });

  it.each([
    { kind: 'CV', save: useSaveCvMutation, remove: useDeleteCvMutation, saveApi: api.saveUserCV, removeApi: api.deleteUserCV, key: queryKeys.userCvs },
    { kind: 'cover letter', save: useSaveCoverLetterMutation, remove: useDeleteCoverLetterMutation, saveApi: api.saveUserCoverLetter, removeApi: api.deleteUserCoverLetter, key: queryKeys.userCoverLetters },
  ])('invalidates the active $kind list only on successful saves and deletes', async ({ save, remove, saveApi, removeApi, key }) => {
    const { client, wrapper } = setup();
    const cacheKey = key(account);
    const otherKey = key('account-b');
    client.setQueryData(cacheKey, []);
    client.setQueryData(otherKey, []);
    const file = new File(['sample document'], 'example.pdf', { type: 'application/pdf' });
    const { result, unmount } = renderHook(() => ({ save: save(account), remove: remove(account) }), { wrapper });
    saveApi.mockResolvedValue({ success: false });
    removeApi.mockResolvedValue(false);
    await act(async () => {
      await result.current.save.mutateAsync({ file, description: 'Example' });
      await result.current.remove.mutateAsync(1);
    });
    expect(client.getQueryState(cacheKey)?.isInvalidated).toBe(false);

    saveApi.mockResolvedValue({ success: true });
    await act(async () => { await result.current.save.mutateAsync({ file, description: 'Example' }); });
    expect(saveApi).toHaveBeenLastCalledWith(file, 'Example', account);
    expect(client.getQueryState(cacheKey)?.isInvalidated).toBe(true);
    client.setQueryData(cacheKey, []);
    removeApi.mockResolvedValue(true);
    await act(async () => { await result.current.remove.mutateAsync(1); });
    expect(removeApi).toHaveBeenLastCalledWith(1, account);
    expect(client.getQueryState(cacheKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherKey)?.isInvalidated).toBe(false);
    unmount();
    client.clear();
  });

  it('exposes avatar upload failures and refreshes the avatar and profile on success', async () => {
    const { client, wrapper } = setup();
    const path = 'example-avatar.png';
    const avatar = queryKeys.avatarUrl(path);
    const profile = queryKeys.profile(account);
    client.setQueryData(avatar, 'old-url');
    client.setQueryData(profile, DEFAULT_PROFILE);
    const { result, unmount } = renderHook(() => useSaveAvatarMutation(account), { wrapper });
    const file = new File(['sample image'], 'example.png', { type: 'image/png' });

    api.saveUserAvatar.mockResolvedValue({ error: 'Upload failed' });
    await act(async () => { await expect(result.current.mutateAsync(file)).rejects.toThrow('Upload failed'); });
    expect(client.getQueryState(avatar)?.isInvalidated).toBe(false);

    api.saveUserAvatar.mockResolvedValue({ path });
    await act(async () => { await expect(result.current.mutateAsync(file)).resolves.toBe(path); });
    expect(api.saveUserAvatar).toHaveBeenLastCalledWith(file, account);
    expect(client.getQueryState(avatar)?.isInvalidated).toBe(true);
    expect(client.getQueryState(profile)?.isInvalidated).toBe(true);
    unmount();
    client.clear();
  });
});
