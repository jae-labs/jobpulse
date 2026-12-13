import { Children, cloneElement, isValidElement } from 'react';
import type { PropsWithChildren, ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PipelineChart } from './PipelineChart';
import { RelevanceDistributionChart } from './RelevanceDistributionChart';

const chart = vi.hoisted(() => ({ active: null as unknown, point: null as unknown }));
// JSDOM cannot measure SVG coordinates. Inject the event payloads Recharts
// supplies after interacting with a plotted point, leaving the widgets real.
vi.mock('recharts', () => {
  const Frame = ({ children }: PropsWithChildren) => <>{children}</>;
  const Surface = ({ children, onClick }: PropsWithChildren<{ onClick: (event: unknown) => void }>) => (
    <>
      <button onClick={() => onClick(chart.active)}>Select chart position</button>
      {Children.map(children, (child) =>
        isValidElement(child) && child.type === 'defs' ? <svg aria-hidden="true">{child}</svg> : child
      )}
    </>
  );
  const Point = ({ children, onClick }: PropsWithChildren<{ onClick: (event: unknown) => void }>) => (
    <><button onClick={() => onClick(chart.point)}>Select plotted point</button>{children}</>
  );
  const Empty = () => null;
  return {
    ResponsiveContainer: Frame,
    AreaChart: Surface,
    BarChart: Surface,
    Area: Point,
    Bar: Point,
    XAxis: Empty,
    YAxis: Empty,
    CartesianGrid: Empty,
    Cell: Empty,
    Tooltip: ({ content }: { content: ReactElement<{ active: boolean; payload: unknown[]; label: string }> }) =>
      chart.point ? cloneElement(content, { active: true, payload: [{ payload: chart.point }], label: 'Example tier' }) : null,
  };
});

describe('chart selection', () => {
  beforeEach(() => {
    chart.active = null;
    chart.point = null;
  });

  it.each([
    [{ activePayload: [{ payload: { min: 70 } }] }, 70],
    [{ activeLabel: 'Example tier' }, 60],
    [{ activeTooltipIndex: 0 }, 60],
  ])('selects the relevance threshold from the available chart information (%#)', (event, expected) => {
    chart.active = event;
    const select = vi.fn();
    render(<RelevanceDistributionChart distribution={[{ range: 'Example tier', min: 60, count: 1 }]} onSelectTier={select} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select chart position' }));
    expect(select).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('does not apply an unmatched selection and uses the plotted tier on direct clicks', () => {
    chart.active = { activeLabel: 'No matching tier' };
    chart.point = { range: 'Example tier', min: 60, count: 1 };
    const select = vi.fn();
    render(<RelevanceDistributionChart distribution={[{ range: 'Example tier', min: 60, count: 1 }]} onSelectTier={select} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select chart position' }));
    expect(select).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Select plotted point' }));
    expect(select).toHaveBeenCalledExactlyOnceWith(60);
    select.mockClear();
    fireEvent.click(screen.getByText('1 position'));
    expect(select).toHaveBeenCalledExactlyOnceWith(60);
  });

  it('selects the pipeline stage by chart label and tooltip', () => {
    chart.active = { activeLabel: 'Applied' };
    chart.point = { status: 'applied', fullName: 'Applied', count: 3, avgMatch: 72, fill: 'currentColor' };
    const select = vi.fn();
    render(<PipelineChart counts={{ applied: 3 }} stageAverages={{ applied: 72 }} onSelectStatus={select} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select chart position' }));
    expect(select).toHaveBeenCalledExactlyOnceWith('applied');
    select.mockClear();
    fireEvent.click(screen.getByText('3 roles'));
    expect(select).toHaveBeenCalledExactlyOnceWith('applied');
    select.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Select plotted point' }));
    expect(select).toHaveBeenCalledExactlyOnceWith('applied');
  });
});
