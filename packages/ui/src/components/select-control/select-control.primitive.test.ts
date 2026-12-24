import { checkServer, mount } from '@ui-sdk/core/testing';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';

import { selectControl } from './select-control.primitive.ts';

test('reports a new value and its cause, and leaves the value to its parent', () => {
  const onValueChange = vi.fn();
  const view = mount(selectControl, { value: 'light', onValueChange }, '<root></root>');

  onTestFinished(view.unmount);

  view.api.setValue('dark', { reason: 'item-press' });
  expect(onValueChange).toHaveBeenCalledExactlyOnceWith(
    'dark',
    expect.objectContaining({ reason: 'item-press' })
  );
  expect(view.state.value).toBe('light');
});

test('renders on the server', () => {
  expect(checkServer(selectControl, { value: 'light' }, '<root>Light</root>')).toContain('Light');
});
