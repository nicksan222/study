import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { test, vi, expect } from 'vite-plus/test';

import { Dialog, DialogPopup, DialogTitle } from '../dialog.tsx';
import { SelectControl } from './select-control.tsx';

const options = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
];

test('shows option labels and commits string values through keyboard selection', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();

  function Example() {
    const [value, setValue] = useState('system');

    return (
      <SelectControl
        label="Appearance"
        value={value}
        options={options}
        onValueChange={(nextValue) => {
          changed(nextValue);
          setValue(nextValue);
        }}
      />
    );
  }

  render(<Example />);
  const trigger = screen.getByRole('combobox', { name: 'Appearance' });

  expect(trigger).toHaveTextContent('System');
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('listbox', { name: 'Appearance' })).toBeInTheDocument();
  expect(await screen.findByRole('option', { name: 'System' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await user.keyboard('{ArrowDown}{Enter}');
  expect(changed).toHaveBeenCalledWith('light');
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(trigger).toHaveTextContent('Light');
  expect(trigger).toHaveFocus();
});

test('returns focus to the trigger once a save that disabled it settles', async () => {
  const user = userEvent.setup();
  let settle = () => {};

  function Example() {
    const [value, setValue] = useState('system');
    const [saving, setSaving] = useState(false);

    return (
      <SelectControl
        label="Appearance"
        value={value}
        options={options}
        disabled={saving}
        onValueChange={(nextValue) => {
          setValue(nextValue);
          setSaving(true);
          settle = () => setSaving(false);
        }}
      />
    );
  }

  render(<Example />);
  const trigger = screen.getByRole('combobox', { name: 'Appearance' });

  await user.click(trigger);
  await user.click(await screen.findByRole('option', { name: 'Dark' }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toBeDisabled());
  settle();
  await waitFor(() => expect(trigger).toHaveFocus());
});

test('does not open or change when disabled', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();

  render(
    <SelectControl
      label="Appearance"
      value="dark"
      options={options}
      onValueChange={changed}
      disabled
    />
  );
  const trigger = screen.getByRole('combobox', { name: 'Appearance' });

  expect(trigger).toBeDisabled();
  expect(trigger).toHaveTextContent('Dark');
  await user.click(trigger);
  await user.keyboard('{Enter}{ArrowDown}');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled();
});

test('passes empty values and disabled options through to the list', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();

  render(
    <SelectControl
      label="Match"
      value="light"
      options={[
        { value: '', label: 'Choose' },
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark', disabled: true }
      ]}
      onValueChange={changed}
    />
  );
  await user.click(screen.getByRole('combobox', { name: 'Match' }));
  expect(await screen.findByRole('option', { name: 'Dark' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await user.click(screen.getByRole('option', { name: 'Choose' }));
  expect(changed).toHaveBeenCalledExactlyOnceWith('');
});

test.each(['list', 'trigger'])(
  'closes only the list when Escape is pressed on the %s inside a dialog',
  async (target) => {
    const user = userEvent.setup();

    render(
      <Dialog defaultOpen>
        <DialogPopup closeLabel="Close">
          <DialogTitle>Settings</DialogTitle>
          <SelectControl
            label="Appearance"
            value="light"
            options={options}
            onValueChange={vi.fn()}
          />
        </DialogPopup>
      </Dialog>
    );
    const trigger = await screen.findByRole('combobox', { name: 'Appearance' });

    await user.click(trigger);
    expect(await screen.findByRole('listbox')).toBeInTheDocument();

    if (target === 'trigger') trigger.focus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  }
);

test('lets an agent find the select by its label and set an option', async () => {
  const agent = createAgent();

  function Example() {
    const [value, setValue] = useState('light');

    return (
      <SelectControl label="Appearance" value={value} options={options} onValueChange={setValue} />
    );
  }

  render(<Example />);
  const entries = agent.snapshot().filter((entry) => !entry.offPage);

  expect(entries.map((entry) => entry.label)).toStrictEqual(['Appearance']);

  const result = await agent.act({
    steps: [{ ref: 'Appearance', action: 'setValue', args: ['Dark'] }]
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(screen.getByRole('combobox', { name: 'Appearance' })).toHaveTextContent('Dark');
});

test('refuses an agent that picks a disabled option', async () => {
  const agent = createAgent();
  const changed = vi.fn();

  render(
    <SelectControl
      label="Appearance"
      value="light"
      options={[
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark', disabled: true }
      ]}
      onValueChange={changed}
    />
  );
  const result = await agent.act({
    steps: [{ ref: 'Appearance', action: 'setValue', args: ['Dark'] }]
  });

  expect(result.ok).toBe(false);
  expect(result.error?.message).toContain('disabled');
  expect(changed).not.toHaveBeenCalled();
});
