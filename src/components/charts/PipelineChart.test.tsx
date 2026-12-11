import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PipelineChart } from './PipelineChart';

describe('PipelineChart', () => {
  const mockCounts = {
    new: 8,
    applied: 3,
    interviewing: 1,
    rejected: 0,
  };

  const mockStageAverages = {
    new: 100,
    applied: 100,
    interviewing: 100,
    rejected: 0,
  };

  it('renders all four pipeline stages (New, Applied, Interview, Rejected) in both chart axis and summary pills', () => {
    const { container } = render(
      <PipelineChart
        counts={mockCounts}
        stageAverages={mockStageAverages}
      />
    );

    const ticks = [...container.querySelectorAll('svg text')].map((tick) => tick.textContent);
    expect(ticks.filter((text) => ['New', 'Applied', 'Interview', 'Rejected'].includes(text ?? '')))
      .toEqual(['New', 'Applied', 'Interview', 'Rejected']);

    for (const [stage, count] of [['New', 8], ['Applied', 3], ['Interview', 1], ['Rejected', 0]] as const) {
      const pill = screen.getByRole('button', { name: new RegExp(`^${stage}`) });
      expect(within(pill).getByText(String(count), { exact: true })).toBeVisible();
    }
  });

  it('selects independently from the Interview pill and the Applied axis tick', () => {
    const handleSelectStatus = vi.fn();
    const { container } = render(
      <PipelineChart counts={mockCounts} stageAverages={mockStageAverages} onSelectStatus={handleSelectStatus} />
    );

    fireEvent.click(screen.getByRole('button', { name: /^Interview/ }));
    const appliedTicks = [...container.querySelectorAll('svg text')].filter((tick) => tick.textContent === 'Applied');
    expect(appliedTicks).toHaveLength(1);
    fireEvent.click(appliedTicks[0]);

    expect(handleSelectStatus.mock.calls).toEqual([['interviewing'], ['applied']]);
  });

  it('does not turn unassessed stages into zero-percent match averages', () => {
    render(<PipelineChart counts={mockCounts} stageAverages={{}} />);
    expect(screen.getAllByText('8').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/avg match/)).not.toBeInTheDocument();
  });
});
