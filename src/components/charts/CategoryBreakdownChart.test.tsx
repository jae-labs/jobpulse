import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import i18n from '../../lib/i18n';
import { CategoryBreakdownChart } from './CategoryBreakdownChart';

describe('CategoryBreakdownChart sector navigation', () => {
  afterEach(async () => { await i18n.changeLanguage('en'); });

  it('exposes all 20 sectors plus Other and Uncategorized as keyboard-accessible targets', () => {
    const onSelect = vi.fn();
    const categories = [
      ...Array.from({ length: 20 }, (_, i) => ({ name: `Synthetic Sector ${i + 1}`, value: 10, avgMatch: 80 })),
      { name: 'Other', value: 5, avgMatch: 60 },
      { name: 'Uncategorized', value: 2, avgMatch: 0 },
    ];
    render(<CategoryBreakdownChart categories={categories} onSelectCategory={onSelect} />);
    expect(screen.getByTitle('Synthetic Sector 20')).toHaveAttribute('type', 'button');
    const other = screen.getByTitle('Other');
    expect(other).toHaveAttribute('type', 'button');
    fireEvent.click(other);
    expect(onSelect).toHaveBeenCalledWith('Other');
    fireEvent.click(screen.getByTitle('Uncategorized'));
    expect(onSelect).toHaveBeenLastCalledWith('Uncategorized');
  });

  it('shows share of the whole result set and restores the selected sector after hover', () => {
    const onSelect = vi.fn();
    render(<CategoryBreakdownChart
      categories={[
        { name: 'Synthetic Platform', value: 12, avgMatch: 80 },
        { name: 'Synthetic Design', value: 3, avgMatch: 55 },
      ]}
      totalJobs={50}
      onSelectCategory={onSelect}
    />);
    const platform = screen.getByTitle('Synthetic Platform');
    const design = screen.getByTitle('Synthetic Design');

    expect(screen.getByRole('button', { name: 'Synthetic Platform' })).toHaveTextContent('24%');
    fireEvent.click(design);
    expect(screen.getByRole('button', { name: 'Synthetic Design' })).toHaveTextContent('6%');

    fireEvent.mouseEnter(platform);
    expect(screen.getByRole('button', { name: 'Synthetic Platform' })).toHaveTextContent('24%');
    fireEvent.mouseLeave(platform);

    const selected = screen.getByRole('button', { name: 'Synthetic Design' });
    expect(selected).toHaveTextContent('6%');
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('Synthetic Design');
    fireEvent.click(selected);
    expect(onSelect.mock.calls).toEqual([['Synthetic Design'], ['Synthetic Design']]);
  });

  it('translates Other without changing its database filter value', async () => {
    await i18n.changeLanguage('pt-BR');
    const onSelect = vi.fn();
    render(<CategoryBreakdownChart categories={[{ name: 'Other', value: 10, avgMatch: 60 }]}
      onSelectCategory={onSelect} />);
    fireEvent.click(screen.getByTitle('Outros'));
    expect(onSelect).toHaveBeenCalledWith('Other');
  });
});
