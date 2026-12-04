import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Textarea } from './Textarea';

describe('Textarea', () => {
  it.each([
    ['default', 'text-sm'],
    ['compact', 'text-xs'],
  ] as const)('preserves relaxed line spacing at %s density', (density, sizeClass) => {
    render(<Textarea aria-label="Notes" density={density} />);
    expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveClass(sizeClass, 'leading-relaxed');
  });

  it('lets the caller override line spacing', () => {
    render(<Textarea aria-label="Notes" className="leading-tight" />);
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    expect(notes).toHaveClass('leading-tight');
    expect(notes).not.toHaveClass('leading-relaxed');
  });
});
