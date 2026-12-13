import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileDocuments } from './ProfileDocuments';

const api = vi.hoisted(() => ({
  cvQuery: vi.fn(),
  letterQuery: vi.fn(),
  saveCv: vi.fn(),
  saveLetter: vi.fn(),
  deleteCv: vi.fn(),
  deleteLetter: vi.fn(),
  getCvUrl: vi.fn(),
  getLetterUrl: vi.fn(),
  refetchCv: vi.fn(),
  refetchLetter: vi.fn(),
}));

vi.mock('../../hooks/use-queries', () => ({
  useUserCvsQuery: api.cvQuery,
  useUserCoverLettersQuery: api.letterQuery,
  useSaveCvMutation: () => ({ mutateAsync: api.saveCv, isPending: false }),
  useSaveCoverLetterMutation: () => ({ mutateAsync: api.saveLetter, isPending: false }),
  useDeleteCvMutation: () => ({ mutateAsync: api.deleteCv }),
  useDeleteCoverLetterMutation: () => ({ mutateAsync: api.deleteLetter }),
}));

vi.mock('../../lib/user-profile', () => ({
  MAX_DOCUMENT_SIZE_BYTES: 10 * 1024 * 1024,
  getUserCVSignedUrl: api.getCvUrl,
  getUserCoverLetterSignedUrl: api.getLetterUrl,
}));

const resume = { id: 21, file_name: 'example-resume.pdf', file_size: 2048, uploaded_at: '2026-01-05T00:00:00Z' };
const letter = { id: 22, file_name: 'example-letter.pdf', description: 'Example draft', file_size: 1048576, uploaded_at: '2026-01-05T00:00:00Z' };

function renderDocuments(userId: string | null = 'user-fixture') {
  return render(<ProfileDocuments userId={userId} />);
}

function upload(container: HTMLElement, section: 'resume' | 'letter', file: File) {
  const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
  fireEvent.change(inputs[section === 'resume' ? 0 : 1], { target: { files: [file] } });
}

describe('ProfileDocuments', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.cvQuery.mockReturnValue({ data: [resume], refetch: api.refetchCv });
    api.letterQuery.mockReturnValue({ data: [letter], refetch: api.refetchLetter });
    api.saveCv.mockResolvedValue({ success: true });
    api.saveLetter.mockResolvedValue({ success: true });
  });

  it('lets the user retry both document lists after a load error', () => {
    api.cvQuery.mockReturnValue({ error: new Error('Example load error'), refetch: api.refetchCv });
    renderDocuments();

    expect(screen.getByRole('alert')).toHaveTextContent('Your documents could not be loaded.');
    expect(screen.getByText('No resumes uploaded yet.')).toBeInTheDocument();
    expect(screen.getByText('Example draft')).toBeInTheDocument();
    expect(screen.getByText(/1\.0 MB/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(api.refetchCv).toHaveBeenCalledTimes(1);
    expect(api.refetchLetter).toHaveBeenCalledTimes(1);
  });

  it('uploads the resume with a trimmed description and clears it only on success', async () => {
    const { container } = renderDocuments();
    const description = screen.getByRole('textbox', { name: 'Resume / CV description' });
    fireEvent.change(description, { target: { value: '  Example draft  ' } });

    const file = new File(['synthetic document'], 'example-upload.pdf', { type: 'application/pdf' });
    upload(container, 'resume', file);

    expect(await screen.findByText('example-upload.pdf uploaded successfully!')).toBeInTheDocument();
    expect(api.saveCv).toHaveBeenCalledExactlyOnceWith({ file, description: 'Example draft' });
    expect(api.saveLetter).not.toHaveBeenCalled();
    expect(description).toHaveValue('');
  });

  it('routes cover letters separately and surfaces an upload rejection', async () => {
    api.saveLetter.mockRejectedValueOnce(new Error('Example upload rejection'));
    const { container } = renderDocuments();
    const file = new File(['synthetic document'], 'example-upload.pdf');
    upload(container, 'letter', file);

    expect(await screen.findByText('Example upload rejection')).toBeInTheDocument();
    expect(api.saveLetter).toHaveBeenCalledExactlyOnceWith({ file, description: undefined });
    expect(api.saveCv).not.toHaveBeenCalled();
  });

  it('does not send an oversize file to the upload service', () => {
    const { container } = renderDocuments();
    const file = new File(['synthetic document'], 'example-upload.pdf');
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 });
    upload(container, 'resume', file);
    expect(screen.getByText('File is too large. Maximum size is 10MB.')).toBeInTheDocument();
    expect(api.saveCv).not.toHaveBeenCalled();
  });

  it('reports a download error and enables the button again', async () => {
    api.getCvUrl.mockRejectedValueOnce(new Error('Example download rejection'));
    renderDocuments();
    const button = screen.getByRole('button', { name: 'Download Resume' });
    fireEvent.click(button);

    expect(await screen.findByText('Failed to download CV.')).toBeInTheDocument();
    expect(api.getCvUrl).toHaveBeenCalledExactlyOnceWith(resume.id);
    expect(button).toBeEnabled();
  });

  it('starts a cover-letter download under the filename returned by the service', async () => {
    const clicked = vi.fn<(name: string, url: string) => void>();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked(this.download, this.href);
    });
    try {
      api.getLetterUrl.mockResolvedValueOnce({ signedUrl: 'https://example.invalid/document', fileName: 'example-final.pdf' });
      renderDocuments();
      fireEvent.click(screen.getByRole('button', { name: 'Download Cover Letter' }));

      await waitFor(() => expect(clicked).toHaveBeenCalledExactlyOnceWith('example-final.pdf', 'https://example.invalid/document'));
      expect(api.getLetterUrl).toHaveBeenCalledExactlyOnceWith(letter.id);
      expect(api.getCvUrl).not.toHaveBeenCalled();
    } finally {
      click.mockRestore();
    }
  });

  it('does not delete without confirmation and removes only the chosen resume when confirmed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      api.deleteCv.mockResolvedValueOnce(true);
      renderDocuments();
      const button = screen.getByRole('button', { name: 'Delete Resume' });
      fireEvent.click(button);
      expect(api.deleteCv).not.toHaveBeenCalled();
      fireEvent.click(button);

      await waitFor(() => expect(api.deleteCv).toHaveBeenCalledExactlyOnceWith(resume.id));
      expect(await screen.findByText('CV removed.')).toBeInTheDocument();
      expect(api.deleteLetter).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });
  it('keeps the resume draft after an upload refusal so the same file can be retried', async () => {
    api.saveCv.mockResolvedValueOnce({ success: false });
    const { container } = renderDocuments();
    const description = screen.getByRole('textbox', { name: 'Resume / CV description' });
    fireEvent.change(description, { target: { value: 'Example draft to retain' } });
    const file = new File(['synthetic document'], 'example-retry.pdf', { type: 'application/pdf' });

    upload(container, 'resume', file);

    expect(await screen.findByText('Failed to upload CV.')).toBeInTheDocument();
    expect(description).toHaveValue('Example draft to retain');
    upload(container, 'resume', file);

    expect(await screen.findByText('example-retry.pdf uploaded successfully!')).toBeInTheDocument();
    expect(api.saveCv.mock.calls).toEqual([
      [{ file, description: 'Example draft to retain' }],
      [{ file, description: 'Example draft to retain' }],
    ]);
    expect(description).toHaveValue('');
  });

  it('does not navigate on a refused download and retries using the displayed filename', async () => {
    const clicked = vi.fn<(name: string) => void>();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked(this.download);
    });
    try {
      api.getCvUrl
        .mockResolvedValueOnce({ error: 'Example download unavailable' })
        .mockResolvedValueOnce({ signedUrl: 'https://example.invalid/retried-document' });
      renderDocuments();
      const button = screen.getByRole('button', { name: 'Download Resume' });
      fireEvent.click(button);

      expect(await screen.findByText('Example download unavailable')).toBeInTheDocument();
      expect(clicked).not.toHaveBeenCalled();
      expect(button).toBeEnabled();

      fireEvent.click(button);
      await waitFor(() => expect(clicked).toHaveBeenCalledExactlyOnceWith(resume.file_name));
      expect(api.getCvUrl.mock.calls).toEqual([[resume.id], [resume.id]]);
    } finally {
      click.mockRestore();
    }
  });

  it('reports a cover-letter deletion rejection and allows the deletion to be retried', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      api.deleteLetter.mockRejectedValueOnce(new Error('Example delete rejection')).mockResolvedValueOnce(true);
      renderDocuments();
      const button = screen.getByRole('button', { name: 'Delete Cover Letter' });
      fireEvent.click(button);

      expect(await screen.findByText('Failed to delete document.')).toBeInTheDocument();
      expect(screen.queryByText('Cover letter removed.')).not.toBeInTheDocument();
      expect(screen.getByText(letter.file_name)).toBeInTheDocument();

      fireEvent.click(button);
      expect(await screen.findByText('Cover letter removed.')).toBeInTheDocument();
      expect(api.deleteLetter.mock.calls).toEqual([[letter.id], [letter.id]]);
      expect(api.deleteCv).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });
});
