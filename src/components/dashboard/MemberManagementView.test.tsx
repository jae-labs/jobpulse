import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemberManagementView } from './MemberManagementView';
import type { InvitationItem } from '../../hooks/use-queries';

const mockMutateAsync = vi.fn();
const mockRevokeMutateAsync = vi.fn();
const directory = vi.hoisted(() => ({ state: vi.fn(), retry: vi.fn(), fetchNext: vi.fn() }));

const mockInvitations: InvitationItem[] = [
  {
    id: 1,
    email: 'teammate@example.com',
    role: 'member',
    status: 'pending',
    invite_code: 'abc123code',
    created_at: '2026-09-20T10:00:00Z',
    accepted_at: null,
    invited_by: 'user-1',
  },
  {
    id: 2,
    email: 'peer@example.com',
    role: 'member',
    status: 'accepted',
    invite_code: 'def456code',
    created_at: '2026-09-18T10:00:00Z',
    accepted_at: '2026-09-18T12:00:00Z',
    invited_by: 'user-1',
  },
];

vi.mock('../../hooks/use-queries', () => ({
  useInvitationsQuery: directory.state,
  useCreateInvitationMutation: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
  }),
  useDeleteInvitationMutation: () => ({
    mutateAsync: mockRevokeMutateAsync,
    isPending: false,
  }),
}));

describe('MemberManagementView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    directory.state.mockReset().mockReturnValue({ data: mockInvitations, isLoading: false });
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('renders the invite form and directory as a page', () => {
    render(<MemberManagementView currentUserId="admin@example.com" />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Invite and manage members');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Invitations and members');
    expect(screen.getByText('teammate@example.com')).toBeInTheDocument();
    expect(screen.getByText('peer@example.com')).toBeInTheDocument();
  });

  it('shows a lookup failure instead of stale results and brings the directory back after retry', () => {
    directory.state.mockReturnValue({ data: mockInvitations, isError: true, isLoading: false, refetch: directory.retry });
    const view = render(<MemberManagementView currentUserId="synthetic-directory-owner" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load data.');
    expect(screen.queryByText(mockInvitations[0].email)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(directory.retry).toHaveBeenCalledTimes(1);

    directory.state.mockReturnValue({ data: mockInvitations, isError: false, isLoading: false, refetch: directory.retry });
    view.rerender(<MemberManagementView currentUserId="synthetic-directory-owner" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(mockInvitations[0].email)).toBeVisible();
  });

  it('disables pagination while fetching and removes it when the last invitations arrive', () => {
    const props = { currentUserId: 'synthetic-directory-owner' };
    directory.state.mockReturnValue({ data: mockInvitations.slice(0, 1), hasNextPage: true, fetchNextPage: directory.fetchNext });
    const view = render(<MemberManagementView {...props} />);
    const next = screen.getByRole('button', { name: 'Load more' });
    fireEvent.click(next);
    expect(directory.fetchNext).toHaveBeenCalledTimes(1);

    directory.state.mockReturnValue({ data: mockInvitations.slice(0, 1), hasNextPage: true, isFetchingNextPage: true, fetchNextPage: directory.fetchNext });
    view.rerender(<MemberManagementView {...props} />);
    const pending = screen.getByRole('button', { name: 'Loading...' });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(directory.fetchNext).toHaveBeenCalledTimes(1);

    directory.state.mockReturnValue({ data: mockInvitations, hasNextPage: false });
    view.rerender(<MemberManagementView {...props} />);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByText(mockInvitations[0].email)).toBeVisible();
    expect(screen.getByText(mockInvitations[1].email)).toBeVisible();
  });

  it('submits new invitation and displays generated link', async () => {
    mockMutateAsync.mockResolvedValueOnce({
      success: true,
      id: 3,
      email: 'newperson@example.com',
      role: 'member',
      invite_code: 'token789',
    });

    render(<MemberManagementView currentUserId="admin@example.com" />);

    const emailInput = screen.getByPlaceholderText(/name@example\.com/i);
    fireEvent.change(emailInput, { target: { value: 'newperson@example.com' } });

    const submitBtn = screen.getByRole('button', { name: /^Invite$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        email: 'newperson@example.com',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Invitation link created!/i)).toBeInTheDocument();
    });
  });

  it('displays link when inviting someone who already has a pending invitation', async () => {
    mockMutateAsync.mockResolvedValueOnce({
      success: true,
      id: 1,
      email: 'teammate@example.com',
      role: 'member',
      invite_code: 'abc123code',
      already_pending: true,
    });

    render(<MemberManagementView currentUserId="admin@example.com" />);

    const emailInput = screen.getByPlaceholderText(/name@example\.com/i);
    fireEvent.change(emailInput, { target: { value: 'teammate@example.com' } });

    const submitBtn = screen.getByRole('button', { name: /^Invite$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        email: 'teammate@example.com',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Invitation link created!/i)).toBeInTheDocument();
      const input = screen.getByDisplayValue(/invite=abc123code/);
      expect(input).toBeInTheDocument();
    });
  });

  it('formats PostgrestError objects correctly instead of [object Object]', async () => {
    mockMutateAsync.mockRejectedValueOnce({
      message: 'function gen_random_bytes does not exist',
      details: null,
      hint: null,
      code: '42883',
    });

    render(<MemberManagementView currentUserId="admin@example.com" />);

    const emailInput = screen.getByPlaceholderText(/name@example\.com/i);
    fireEvent.change(emailInput, { target: { value: 'fail@example.com' } });

    const submitBtn = screen.getByRole('button', { name: /^Invite$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/function gen_random_bytes does not exist/i)).toBeInTheDocument();
      expect(screen.queryByText(/\[object Object\]/)).toBeNull();
    });
  });

  it('omits Copy from previous invitations but keeps it for a newly generated link', async () => {
    mockMutateAsync.mockResolvedValueOnce({
      success: true,
      id: 3,
      email: 'newperson@example.com',
      role: 'member',
      invite_code: 'token789',
    });

    render(<MemberManagementView currentUserId="admin@example.com" />);

    expect(screen.queryByRole('button', { name: /^Copy$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Delete$/i })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/name@example\.com/i), {
      target: { value: 'newperson@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Invite$/i }));

    const copyButton = await screen.findByRole('button', { name: /^Copy$/i });
    await act(async () => {
      fireEvent.click(copyButton);
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining('invite=token789')
    );
  });

  it('lets the user correct an incomplete address before creating an invitation', async () => {
    mockMutateAsync.mockResolvedValueOnce({ success: true, invite_code: 'synthetic-invite' });
    render(<MemberManagementView currentUserId="synthetic-directory-owner" />);

    const email = screen.getByRole('textbox', { name: 'Email address' });
    const invite = screen.getByRole('button', { name: 'Invite' });
    fireEvent.change(email, { target: { value: 'sample@example' } });
    fireEvent.click(invite);
    expect(screen.getByText('Please enter a valid email address.')).toBeVisible();
    expect(mockMutateAsync).not.toHaveBeenCalled();

    fireEvent.change(email, { target: { value: 'Sample@EXAMPLE.COM' } });
    fireEvent.click(invite);
    const link = await screen.findByDisplayValue(/invite=synthetic-invite/);
    expect(mockMutateAsync).toHaveBeenCalledExactlyOnceWith({ email: 'sample@example.com' });
    expect(screen.queryByText('Please enter a valid email address.')).not.toBeInTheDocument();
    expect(link).toHaveValue(new URL('/?invite=synthetic-invite&email=sample%40example.com', window.location.origin).href);
  });

  it('copies the generated link using the fallback when the clipboard API denies access', async () => {
    mockMutateAsync.mockResolvedValueOnce({ success: true, invite_code: 'synthetic-fallback' });
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('Clipboard unavailable'));
    render(<MemberManagementView currentUserId="synthetic-directory-owner" />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
      target: { value: 'example@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    const link = await screen.findByDisplayValue<HTMLInputElement>(/invite=synthetic-fallback/);
    fireEvent.click(link);
    expect(link.selectionStart).toBe(0);
    expect(link.selectionEnd).toBe(link.value.length);
    const copyButton = screen.getByRole('button', { name: 'Copy' });
    const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
    let copiedText = '';
    const copy = vi.fn(() => {
      const field = document.body.querySelector('textarea');
      copiedText = field?.value.slice(field.selectionStart, field.selectionEnd) ?? '';
      return true;
    });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
    vi.useFakeTimers();

    try {
      await act(async () => fireEvent.click(copyButton));
      expect(copy).toHaveBeenCalledExactlyOnceWith('copy');
      expect(copiedText).toBe(link.value);
      expect(document.body.querySelector('textarea')).not.toBeInTheDocument();
      expect(copyButton).toHaveAttribute('title', 'Copied!');

      act(() => vi.advanceTimersByTime(2500));
      expect(copyButton).toHaveAttribute('title', 'Copy');
    } finally {
      vi.useRealTimers();
      if (original) Object.defineProperty(document, 'execCommand', original);
      else Reflect.deleteProperty(document, 'execCommand');
    }
  });

  it('invokes revoke mutation when clicking delete button', async () => {
    mockRevokeMutateAsync.mockResolvedValueOnce({ success: true });

    render(<MemberManagementView currentUserId="admin@example.com" />);

    const deleteBtn = screen.getByTitle(/Delete/i);
    fireEvent.click(deleteBtn);

    expect(mockRevokeMutateAsync).toHaveBeenCalledWith(1);
  });
});
