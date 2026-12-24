import { createChange, definePrimitive } from '@ui-sdk/core';
import { mount } from '@ui-sdk/core/testing';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';

import { createEscapeContainment } from './escape-containment.primitive.ts';

const popup = definePrimitive({
  name: 'escape-containment-test',
  options: {},
  state: () => ({ open: false }),
  api: (context) => {
    const change = createChange(context);

    return {
      open: () => change('open', true, { reason: 'imperative' }),
      escape: createEscapeContainment(context, {
        close: (event) => change('open', false, { reason: 'escape-key', event })
      })
    };
  },
  slots: (slot) => ({
    root: slot({ on: { keydown: (event, { api }) => api.escape.keydown(event) } })
  })
});

/** Mounts the popup with its button focused, inside a page that listens for keys like a dialog. */
function setup() {
  const view = mount(popup, {}, '<root><button>Trigger</button></root>');
  const outside = vi.fn();
  const listen = (event: KeyboardEvent) => outside(event.key);
  const button = view.root.querySelector('button');

  if (!button) throw new Error('The markup has no button.');

  document.addEventListener('keydown', listen);
  onTestFinished(() => {
    document.removeEventListener('keydown', listen);
    view.unmount();
  });
  button.focus();

  return { view, outside, button };
}

test('Escape closes an open popup without reaching the page', async () => {
  const { view, outside } = setup();

  view.api.open();
  await view.keys('Escape');

  expect(view.state.open).toBe(false);
  expect(view.changes.at(-1)).toMatchObject({ key: 'open', value: false, reason: 'escape-key' });
  expect(outside).not.toHaveBeenCalled();
});

test('Escape stays inside when the popup already closed on it', async () => {
  const { view, outside, button } = setup();

  button.addEventListener('keydown', (event) => event.preventDefault());
  await view.keys('Escape');

  expect(view.changes).toStrictEqual([]);
  expect(outside).not.toHaveBeenCalled();
});

test('Escape reaches the page while the popup is closed', async () => {
  const { view, outside } = setup();

  await view.keys('Escape');

  expect(outside).toHaveBeenCalledExactlyOnceWith('Escape');
});

test('other keys reach the page while the popup is open', async () => {
  const { view, outside } = setup();

  view.api.open();
  await view.keys('ArrowDown');

  expect(view.state.open).toBe(true);
  expect(outside).toHaveBeenCalledExactlyOnceWith('ArrowDown');
});

test('Escape that cancels text composition leaves the popup open', () => {
  const { view, button } = setup();

  view.api.open();
  button.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })
  );

  expect(view.state.open).toBe(true);
});
