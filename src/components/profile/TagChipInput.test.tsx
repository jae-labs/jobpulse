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
