import { checkServer, mount } from '@ui-sdk/core/testing';
import { expect, test } from 'vite-plus/test';

import { selectControl } from './select-control.primitive.ts';

const markup = '<root><button role="combobox">Light</button></root>';

test('Escape closes an open popup and stays inside the control', async () => {
  const view = mount(selectControl, { value: 'light' }, markup);
  const heard: string[] = [];
  const listen = (event: KeyboardEvent) => heard.push(event.key);

  document.addEventListener('keydown', listen);

  try {
    view.api.setOpen(true, { reason: 'trigger-press' });
    view.root.querySelector('button')?.focus();
    await view.keys('Escape');
    expect(view.state.open).toBe(false);
    expect(heard).toStrictEqual([]);

    await view.keys('Escape');
    expect(heard).toStrictEqual(['Escape']);
  } finally {
    document.removeEventListener('keydown', listen);
    view.unmount();
  }
});

test('reports a new value and leaves the state to its controller', () => {
  const values: string[] = [];
  const view = mount(
    selectControl,
    { value: 'light', onValueChange: (value) => values.push(value) },
    markup
  );

  view.api.setValue('dark', { reason: 'item-press' });
  expect(values).toStrictEqual(['dark']);
  expect(view.changes.at(-1)).toMatchObject({ key: 'value', value: 'dark', reason: 'item-press' });
  expect(view.state.value).toBe('light');
  view.unmount();
});

test('renders on the server without reading the page', () => {
  expect(checkServer(selectControl, { value: 'light' }, markup)).toContain('Light');
});
