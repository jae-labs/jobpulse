import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE } from './default-profile';
import { loadUserCoverLettersMetadata, loadUserCVsMetadata, loadUserProfile } from './user-profile';

const account = 'profile-example';
const db = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  order: vi.fn(),
  currentUser: vi.fn(),
  reportError: vi.fn(),
}));
vi.mock('./supabase', () => ({ supabase: { from: db.from } }));
vi.mock('./user-session', () => ({ getCurrentUserId: db.currentUser }));
vi.mock('./logger', () => ({ reportError: db.reportError }));

beforeEach(() => {
  vi.resetAllMocks();
  db.currentUser.mockResolvedValue(account);
  db.from.mockReturnValue(db);
  db.select.mockReturnValue(db);
  db.eq.mockReturnValue(db);
});

describe('profile read normalization', () => {
  it('assembles the display name and normalizes incomplete stored fields', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: {
      first_name: 'Example',
      last_name: 'Candidate',
      target_roles: ['Engineer'],
      target_locations: 'not-an-array',
      tools_software: ['Example Tool'],
      languages: null,
      keywords: 'not-an-array',
      salary_min: '42000',
    }, error: null });

    const profile = await loadUserProfile();

    expect(profile).toMatchObject({
      name: 'Example Candidate',
      phone: '',
      salary_min: 42000,
      target_roles: ['Engineer'],
      target_locations: [],
      tools_software: ['Example Tool'],
      languages: [],
      keywords: [],
    });
    expect(db.from).toHaveBeenCalledExactlyOnceWith('user_profiles');
    expect(db.eq).toHaveBeenCalledExactlyOnceWith('user_id', account);
  });

  it('returns the default when no profile exists, but surfaces backend failures', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'Example profile read failure' } });
    expect(await loadUserProfile()).toEqual(DEFAULT_PROFILE);
    await expect(loadUserProfile()).rejects.toThrow('Example profile read failure');
    expect(db.reportError).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
  });

  it('falls back to the default before looking up a profile when no session exists', async () => {
    db.currentUser.mockRejectedValueOnce(new Error('Active user session required'));
    expect(await loadUserProfile()).toEqual(DEFAULT_PROFILE);
    expect(db.from).not.toHaveBeenCalled();
    expect(db.reportError).not.toHaveBeenCalled();
  });
});

describe('document lists', () => {
  it('loads sorted CV and cover-letter metadata and normalizes nullable fields', async () => {
    const doc = { id: 1, user_id: account, file_name: 'example.pdf', file_size: 2000, mime_type: 'application/pdf', description: null, uploaded_at: null };
    db.order.mockResolvedValueOnce({ data: [doc], error: null }).mockResolvedValueOnce({ data: null, error: null });

    expect(await loadUserCVsMetadata()).toEqual([{ ...doc, description: undefined, uploaded_at: '' }]);
    expect(await loadUserCoverLettersMetadata()).toEqual([]);
    expect(db.from.mock.calls).toEqual([['user_cvs'], ['user_cover_letters']]);
    expect(db.eq.mock.calls).toEqual([['user_id', account], ['user_id', account]]);
    expect(db.order).toHaveBeenCalledWith('uploaded_at', { ascending: false });
  });

  it('reports a metadata failure instead of incorrectly returning an empty list', async () => {
    db.order.mockResolvedValueOnce({ data: null, error: { message: 'Example document read failure' } });
    await expect(loadUserCVsMetadata()).rejects.toThrow('Example document read failure');
  });
});
