import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE } from '../../lib/default-profile';
import { ProfileGeneralInfo } from './ProfileGeneralInfo';

const avatar = vi.hoisted(() => ({ upload: vi.fn(), url: vi.fn() }));
vi.mock('../../hooks/use-queries', () => ({
  useSaveAvatarMutation: () => ({ mutateAsync: avatar.upload, isPending: false }),
}));
vi.mock('../../hooks/use-avatar-url', () => ({ useAvatarUrl: avatar.url }));

function renderInfo(overrides: Partial<React.ComponentProps<typeof ProfileGeneralInfo>> = {}) {
  const onChange = vi.fn();
  const onPhoneChange = vi.fn();
  const view = render(<ProfileGeneralInfo
    formData={DEFAULT_PROFILE}
    onChange={onChange}
    onPhoneChange={onPhoneChange}
    phoneDial="+1"
    phoneNumber="202 555 0100"
    userId="profile-example"
    {...overrides}
  />);
  return { ...view, onChange, onPhoneChange };
}

function selectPhoto(container: HTMLElement, file: File) {
  fireEvent.change(container.querySelector<HTMLInputElement>('input[type=file]')!, { target: { files: [file] } });
}

describe('ProfileGeneralInfo', () => {
  beforeEach(() => {
    avatar.upload.mockReset();
    avatar.url.mockReset();
  });

  it('passes edited identity and phone fields to the profile form', () => {
    const { onChange, onPhoneChange } = renderInfo();
    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Example' } });
    fireEvent.change(screen.getByLabelText('Last Name'), { target: { value: 'Candidate' } });
    fireEvent.change(screen.getByLabelText('LinkedIn Profile URL'), { target: { value: 'https://example.invalid/profile' } });
    fireEvent.change(screen.getByLabelText('Work Authorization / Citizenship'), { target: { value: 'Other' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Select Country' }), { target: { value: '+44' } });
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '202 555 0101' } });

    expect(onChange.mock.calls).toEqual([
      ['first_name', 'Example'],
      ['last_name', 'Candidate'],
      ['linkedin_url', 'https://example.invalid/profile'],
      ['work_authorization', 'Other'],
    ]);
    expect(onPhoneChange.mock.calls).toEqual([['+44', '202 555 0100'], ['+1', '202 555 0101']]);
  });

  it('shows the signed photo and clears the avatar field on removal', () => {
    avatar.url.mockReturnValue('https://example.invalid/photo');
    const { onChange } = renderInfo({ formData: { ...DEFAULT_PROFILE, avatar_url: 'profile-example/avatar' } });
    expect(screen.getByRole('img', { name: 'Profile photo' })).toHaveAttribute('src', 'https://example.invalid/photo');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('avatar_url', '');
  });

  it('handles photo upload errors and applies the returned path only on success', async () => {
    avatar.upload.mockRejectedValueOnce(new Error('Example upload failure')).mockResolvedValueOnce('profile-example/avatar');
    const { container, onChange } = renderInfo();
    const file = new File(['synthetic image'], 'example.png', { type: 'image/png' });

    selectPhoto(container, file);
    expect(await screen.findByRole('alert')).toHaveTextContent('Example upload failure');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    selectPhoto(container, file);
    await waitFor(() => expect(onChange).toHaveBeenCalledExactlyOnceWith('avatar_url', 'profile-example/avatar'));
    expect(avatar.upload.mock.calls).toEqual([[file], [file]]);
  });

  it('does not send an oversize photo to the upload service', () => {
    const { container, onChange } = renderInfo();
    const file = new File(['synthetic image'], 'example.png');
    Object.defineProperty(file, 'size', { value: 2 * 1024 * 1024 + 1 });

    selectPhoto(container, file);
    expect(screen.getByRole('alert')).toHaveTextContent('Profile photo is too large. Maximum size is 2MB.');
    expect(avatar.upload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
