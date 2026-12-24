import { createChange, definePrimitive } from '@ui-sdk/core';
import { mount } from '@ui-sdk/core/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { createEscapeContainment } from './escape-containment.primitive.ts';

const popup = definePrimitive({
  name: 'test-popup',
  options: {},
  state: () => ({ open: false }),
  api: (context) => {
    const change = createChange(context);

    return {
      open: () => change('open', true, { reason: 'trigger-press' }),
      escape: createEscapeContainment(context, {
        close: (event) => change('open', false, { reason: 'escape-key', event })
      })
    };
  },
  slots: (slot) => ({
    root: slot({ on: { keydown: (event, { api }) => api.escape.keydown(event) } }),
    trigger: slot({ press: ({ api }) => api.open() })
  })
});

/** Mounts a closed popup and records the keys that get past it, as a dialog around it would. */
function mountPopup() {
  const view = mount(popup, {}, '<root><trigger as="button">Open</trigger></root>');
  const keysOutside: string[] = [];
  const record = (event: KeyboardEvent) => keysOutside.push(event.key);

  document.addEventListener('keydown', record);
  onTestFinished(() => {
    document.removeEventListener('keydown', record);
    view.unmount();
  });

  return { view, keysOutside };
}

test('Escape closes an open popup and goes no further', async () => {
  const { view, keysOutside } = mountPopup();

  await view.keys('Tab', 'Enter');
  expect(view.state.open).toBe(true);

  await view.keys('Escape');
  expect(view.state.open).toBe(false);
  expect(view.changes.at(-1)).toMatchObject({ key: 'open', reason: 'escape-key' });
  expect(keysOutside).not.toContain('Escape');
});

test('Escape passes through a closed popup', async () => {
  const { view, keysOutside } = mountPopup();

  await view.keys('Tab', 'Escape');
  expect(keysOutside).toContain('Escape');
});

test('Escape goes no further when something inside already handled it', async () => {
  const { view, keysOutside } = mountPopup();

  view.part('trigger')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') event.preventDefault();
  });
  await view.keys('Tab', 'Escape');
  expect(keysOutside).not.toContain('Escape');
});

test('other keys pass through an open popup', async () => {
  const { view, keysOutside } = mountPopup();

  await view.keys('Tab', 'Enter', 'ArrowDown');
  expect(view.state.open).toBe(true);
  expect(keysOutside).toContain('ArrowDown');
});

test('Escape that cancels text composition leaves the popup open', async () => {
  const { view } = mountPopup();

  await view.keys('Tab', 'Enter');
  view
    .part('trigger')
    ?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })
    );
  expect(view.state.open).toBe(true);
});
