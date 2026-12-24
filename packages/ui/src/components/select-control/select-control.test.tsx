import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { settle } from '@ui-sdk/core/testing';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { expect, test, vi } from 'vite-plus/test';

import { Dialog, DialogPopup, DialogTitle } from '../dialog.tsx';
import { SelectControl } from './select-control.tsx';

const agent = createAgent();

const options = [
  { value: '', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'sepia', label: 'Sepia', disabled: true }
];

interface AppearanceProps {
  onChange?: (value: string) => void;
  disabled?: boolean;
}

/** An Appearance select that starts on Light and keeps what is chosen. */
function Appearance({ onChange, disabled }: AppearanceProps) {
  const [value, setValue] = useState('light');

  return (
    <SelectControl
      label="Appearance"
      value={value}
      options={options}
      disabled={disabled}
      onValueChange={(nextValue) => {
        setValue(nextValue);
        onChange?.(nextValue);
      }}
    />
  );
}

function SettingsDialog() {
  return (
    <Dialog defaultOpen>
      <DialogPopup closeLabel="Close">
        <DialogTitle>Settings</DialogTitle>
        <Appearance />
      </DialogPopup>
    </Dialog>
  );
}

const getTrigger = () => screen.getByRole('combobox', { name: 'Appearance' });

const findOption = (name: string) => screen.findByRole('option', { name });

const waitForListToClose = () =>
  waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());

test('chooses an option with the keyboard', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();

  render(<Appearance onChange={onChange} />);
  expect(getTrigger()).toHaveTextContent('Light');

  await user.tab();
  await user.keyboard('{Enter}');
  await findOption('Dark');
  await user.keyboard('{ArrowDown}{Enter}');
  await waitForListToClose();

  expect(onChange).toHaveBeenCalledExactlyOnceWith('dark');
  expect(getTrigger()).toHaveTextContent('Dark');
  expect(getTrigger()).toHaveFocus();
});

test('chooses an option whose value is empty', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();

  render(<Appearance onChange={onChange} />);
  await user.click(getTrigger());
  await user.click(await findOption('System'));

  expect(onChange).toHaveBeenCalledExactlyOnceWith('');
});

test('marks a disabled option', async () => {
  const user = userEvent.setup();

  render(<Appearance />);
  await user.click(getTrigger());

  expect(await findOption('Sepia')).toHaveAttribute('aria-disabled', 'true');
});

test('stays closed while disabled', async () => {
  const user = userEvent.setup();

  render(<Appearance disabled />);
  expect(getTrigger()).toBeDisabled();

  await user.click(getTrigger());
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('takes focus back after a save that disabled it', async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Appearance />);

  await user.click(getTrigger());
  await user.click(await findOption('Dark'));
  await waitForListToClose();

  rerender(<Appearance disabled />);
  // Browsers drop focus from a disabled button, but jsdom keeps it.
  act(() => getTrigger().blur());
  expect(getTrigger()).not.toHaveFocus();

  rerender(<Appearance />);
  await act(settle);
  expect(getTrigger()).toHaveFocus();
});

test('Escape on the list leaves the dialog around it open', async () => {
  const user = userEvent.setup();

  render(<SettingsDialog />);
  await user.click(getTrigger());
  await findOption('Dark');
  await user.keyboard('{Escape}');
  await waitForListToClose();

  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
});

test('Escape on the trigger leaves the dialog around it open', async () => {
  const user = userEvent.setup();

  render(<SettingsDialog />);
  await user.click(getTrigger());
  await findOption('Dark');
  act(() => getTrigger().focus());
  await user.keyboard('{Escape}');
  await waitForListToClose();

  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
});

test('an agent finds the select by its label and chooses an option', async () => {
  render(<Appearance />);

  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label);

  expect(labels).toStrictEqual(['Appearance']);

  const result = await agent.act({
    steps: [{ ref: 'Appearance', action: 'setValue', args: ['Dark'] }]
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(getTrigger()).toHaveTextContent('Dark');
});

test('an agent cannot choose a disabled option', async () => {
  const onChange = vi.fn();

  render(<Appearance onChange={onChange} />);

  const result = await agent.act({
    steps: [{ ref: 'Appearance', action: 'setValue', args: ['Sepia'] }]
  });

  expect(result.ok).toBe(false);
  expect(onChange).not.toHaveBeenCalled();
});
