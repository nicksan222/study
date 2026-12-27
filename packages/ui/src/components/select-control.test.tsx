import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { test, vi, expect } from 'vite-plus/test';

import { SelectControl } from './select-control';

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

test('details an option in the list and keeps the closed control to its label', async () => {
  const user = userEvent.setup();

  render(
    <SelectControl
      label="Provider"
      value="one"
      options={[
        { value: 'one', label: 'One', detail: 'Connected' },
        { value: 'two', label: 'Two' }
      ]}
      onValueChange={vi.fn()}
    />
  );
  const trigger = screen.getByRole('combobox', { name: 'Provider' });

  expect(trigger).toHaveTextContent(/^One$/);
  await user.click(trigger);
  expect(await screen.findByRole('option', { name: 'One Connected' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Two' })).toBeInTheDocument();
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
  expect(trigger.matches(':focus-visible')).toBe(false);
});

test('dismisses with Escape and outside click without changing the selected value', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();

  render(
    <>
      <SelectControl label="Appearance" value="light" options={options} onValueChange={changed} />
      <button type="button">Elsewhere</button>
    </>
  );
  const trigger = screen.getByRole('combobox', { name: 'Appearance' });

  await user.click(trigger);
  expect(await screen.findByRole('listbox')).toBeInTheDocument();
  await user.keyboard('{ArrowDown}{Escape}');
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  expect(await screen.findByRole('listbox')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(changed).not.toHaveBeenCalled();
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

test('keeps disabled options visible while skipping them during keyboard selection', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();

  render(
    <SelectControl
      label="Appearance"
      value="system"
      options={options.map((option) => ({ ...option, disabled: option.value === 'light' }))}
      onValueChange={changed}
    />
  );
  await user.click(screen.getByRole('combobox', { name: 'Appearance' }));
  const unavailable = await screen.findByRole('option', { name: 'Light' });

  expect(unavailable).toHaveAttribute('aria-disabled', 'true');
  await user.click(unavailable);
  expect(changed).not.toHaveBeenCalled();
  await user.keyboard('{ArrowDown}{Enter}');
  expect(changed).toHaveBeenCalledExactlyOnceWith('dark');
});
