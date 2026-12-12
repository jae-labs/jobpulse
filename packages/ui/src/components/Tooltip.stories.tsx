import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Tooltip } from './Tooltip';
import { Button } from './Button';

const meta = { title: 'Components/Tooltip', component: Tooltip,
  tags: ['autodocs'],
  argTypes: { side: { control: 'select', options: ['bottom', 'right'] } },
  parameters: { docs: { description: { component: 'Supplementary hint for one named control. Opens on focus or delayed pointer hover; Escape and activation dismiss it. Tooltip content is noninteractive.' } } },
  args: { label: 'Open details', shortcut: 'F', children: <Button variant="secondary">Details</Button> },
} satisfies Meta<typeof Tooltip>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Sidebar: Story = { args: { side: 'right', label: 'Go to projects', shortcut: '1' } };

export const Keyboard: Story = { play: async ({ canvasElement }) => {
  const button = within(canvasElement).getByRole('button', { name: 'Details' });
  await userEvent.tab();
  await expect(button).toHaveFocus();
  const body = within(canvasElement.ownerDocument.body);
  await waitFor(() => expect(body.getByRole('tooltip')).toBeVisible());
  await userEvent.keyboard('{Enter}');
  await expect(body.queryByRole('tooltip')).not.toBeInTheDocument();
} };
export const LongHint: Story = { args: { label: 'Inspect the complete details and supporting information for the selected item.' } };

export const PointerTransfer: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Details' });
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.hover(button);
    const hint = await body.findByRole('tooltip');
    await waitFor(() => expect(hint).toBeVisible());
    await expect(hint).toHaveTextContent('Open details');
    await expect(button).toHaveAttribute('aria-describedby', hint.id);

    await userEvent.unhover(button);
    await userEvent.hover(hint);
    await expect(hint).toBeVisible();

    await userEvent.unhover(hint);
    await waitFor(() => expect(body.queryByRole('tooltip')).not.toBeInTheDocument());
    await expect(button).not.toHaveAttribute('aria-describedby');
  },
};

export const EscapeDismissal: Story = {
  render: (args) => (
    <div data-testid="containing-overlay">
      <Tooltip {...args} />
      <Button variant="secondary">Next action</Button>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const container = canvas.getByTestId('containing-overlay');
    const trigger = canvas.getByRole('button', { name: 'Details' });
    const receivedKeys: string[] = [];
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') receivedKeys.push(event.key); };
    container.addEventListener('keydown', keydown);
    try {
      await userEvent.tab();
      await expect(trigger).toHaveFocus();
      await waitFor(() => expect(body.getByRole('tooltip')).toBeVisible());

      await userEvent.tab();
      await expect(canvas.getByRole('button', { name: 'Next action' })).toHaveFocus();
      await expect(body.queryByRole('tooltip')).not.toBeInTheDocument();
      await userEvent.tab({ shift: true });
      await expect(trigger).toHaveFocus();
      await waitFor(() => expect(body.getByRole('tooltip')).toBeVisible());

      await userEvent.keyboard('{Escape}');
      await expect(body.queryByRole('tooltip')).not.toBeInTheDocument();
      await expect(trigger).toHaveFocus();
      await expect(receivedKeys).not.toContain('Escape');

      await userEvent.keyboard('{Escape}');
      await expect(receivedKeys).toEqual(['Escape']);
    } finally {
      container.removeEventListener('keydown', keydown);
    }
  },
};
