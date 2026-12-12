import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TagChipInput } from './TagChipInput';

function TagField({ addOnBlur }: { addOnBlur?: boolean }) {
  const [items, setItems] = useState(['Linux', 'SQL']);
  return (
    <TagChipInput
      items={items}
      onChange={setItems}
      addOnBlur={addOnBlur}
      ariaLabel="Skills"
    />
  );
}

function typeTag(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

describe('TagChipInput', () => {
  it.each(['Enter', ','])('does not commit or cancel text composition on %s', (key) => {
    render(<TagField />);
    const input = screen.getByRole('textbox', { name: 'Skills' });

    typeTag(input, 'にほん');
    expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true);
    expect(input).toHaveValue('にほん');
    expect(screen.queryByRole('button', { name: 'Remove にほん' })).not.toBeInTheDocument();

    typeTag(input, '日本語');
    fireEvent.keyDown(input, { key, isComposing: false });
    expect(screen.getByRole('button', { name: 'Remove 日本語' })).toBeVisible();
    expect(input).toHaveValue('');
  });

  it('leaves the WebKit composition-confirming Enter to the input method', () => {
    render(<TagField />);
    const input = screen.getByRole('textbox', { name: 'Skills' });

    typeTag(input, '日本語');
    expect(fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: false })).toBe(true);
    expect(input).toHaveValue('日本語');
    expect(screen.queryByRole('button', { name: 'Remove 日本語' })).not.toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    expect(screen.getByRole('button', { name: 'Remove 日本語' })).toBeVisible();
  });

  it('does not remove an existing chip when Backspace edits a composition', () => {
    render(<TagField />);
    const input = screen.getByRole('textbox', { name: 'Skills' });

    fireEvent.keyDown(input, { key: 'Backspace', isComposing: true });
    expect(screen.getByRole('button', { name: 'Remove SQL' })).toBeVisible();

    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.queryByRole('button', { name: 'Remove SQL' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Linux' })).toBeVisible();
  });

  it('commits a trimmed tag on blur and does not create duplicates or empty tags', () => {
    render(<TagField />);
    const input = screen.getByRole('textbox', { name: 'Skills' });

    typeTag(input, '  PostgreSQL  ');
    fireEvent.blur(input);
    expect(screen.getByRole('button', { name: 'Remove PostgreSQL' })).toBeVisible();

    typeTag(input, ' PostgreSQL ');
    fireEvent.keyDown(input, { key: 'Enter' });
    typeTag(input, '  ');
    fireEvent.keyDown(input, { key: ',' });

    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label')))
      .toEqual(['Remove Linux', 'Remove SQL', 'Remove PostgreSQL']);
  });

  it.each([
    { order: ['Linux', 'SQL'], successor: 'SQL' },
    { order: ['SQL', 'Linux'], successor: 'Linux' },
  ])('keeps focus in the editor when removing chips in order $order', ({ order, successor }) => {
    render(<TagField />);
    const initial = screen.getByRole('button', { name: `Remove ${order[0]}` });
    initial.focus();
    expect(initial).toHaveFocus();

    // Native buttons synthesize a click when activated by the keyboard.
    fireEvent.click(initial);
    const remaining = screen.getByRole('button', { name: `Remove ${successor}` });
    expect(initial).not.toBeInTheDocument();
    expect(remaining).toHaveFocus();

    fireEvent.click(remaining);
    expect(remaining).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Skills' })).toHaveFocus();
  });

  it('keeps an uncommitted draft when blur commit is disabled and removes only the selected chip', () => {
    render(<TagField addOnBlur={false} />);
    const input = screen.getByRole('textbox', { name: 'Skills' });

    typeTag(input, 'TypeScript');
    fireEvent.blur(input);
    expect(input).toHaveValue('TypeScript');
    expect(screen.queryByRole('button', { name: 'Remove TypeScript' })).not.toBeInTheDocument();

    input.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Linux' }));
    expect(screen.queryByRole('button', { name: 'Remove Linux' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove SQL' })).toBeVisible();
    expect(input).toHaveValue('TypeScript');
    expect(input).toHaveFocus();
  });
});
