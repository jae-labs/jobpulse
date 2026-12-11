import { cloneElement, type ReactElement, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import i18n from '../../lib/i18n';
import { SkillsFrequencyChart, type SkillFrequencyItem } from './SkillsFrequencyChart';

const skill = { skill: 'Technical writing', count: 12, percentage: 30 };

vi.mock('recharts', () => {
  const Container = ({ children }: { children: ReactNode }) => children;
  const Axis = () => null;
  return {
    ResponsiveContainer: Container,
    BarChart: Container,
    CartesianGrid: Axis,
    XAxis: Axis,
    YAxis: Axis,
    Cell: Axis,
    // Exercise the product's rendering and selection logic without needing SVG geometry in JSDOM.
    Tooltip: ({ content }: { content: ReactElement<{ active: boolean; payload: { payload: SkillFrequencyItem }[]; label: string }> }) =>
      cloneElement(content, { active: true, payload: [{ payload: skill }], label: skill.skill }),
    Bar: ({ onClick }: { onClick: (point: unknown) => void }) => (
      <>
        <button type="button" onClick={() => onClick({ payload: skill })}>Select bar</button>
        <button type="button" onClick={() => onClick({})}>Empty bar</button>
      </>
    ),
  };
});

it('shows the skill share and forwards selection from a bar or its details', async () => {
  await i18n.changeLanguage('en');
  const onSelectSkill = vi.fn();
  render(<SkillsFrequencyChart topSkills={[skill]} onSelectSkill={onSelectSkill} />);
  const details = screen.getByText('Present in 12 roles (30%)');
  fireEvent.click(screen.getByRole('button', { name: 'Empty bar' }));
  expect(onSelectSkill).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Select bar' }));
  expect(onSelectSkill).toHaveBeenCalledExactlyOnceWith(skill.skill);
  fireEvent.click(details);
  expect(onSelectSkill.mock.calls).toEqual([[skill.skill], [skill.skill]]);
});
