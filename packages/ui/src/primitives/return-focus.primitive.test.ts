import { definePrimitive } from '@ui-sdk/core';
import { settle } from '@ui-sdk/core/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { createReturnFocus } from './return-focus.primitive.ts';

/** Renders a focused control beside another field, and disables it the way a save does. */
function setup() {
  const button = document.createElement('button');
  const field = document.createElement('input');
  const id = 'control';
  const control = definePrimitive({
    name: 'return-focus-test',
    options: { disabled: 'boolean' },
    state: (_options: { disabled?: boolean }) => ({}),
    api: (context) => createReturnFocus(context, { target: () => button }),
    slots: (slot) => ({ root: slot({}) })
  });
  const instance = control({ id, disabled: false });

  button.addEventListener('focusout', (event) => instance.api.focusout(event));
  document.body.append(button, field);
  onTestFinished(() => {
    instance.destroy();
    button.remove();
    field.remove();
  });
  button.focus();

  return {
    button,
    field,
    returnFocus: instance.api,
    /** Browsers drop focus from a disabled element; jsdom leaves it, so blur it here. */
    disable() {
      button.disabled = true;
      instance.setOptions({ id, disabled: true });
      button.blur();
    },
    async enable() {
      button.disabled = false;
      instance.setOptions({ id, disabled: false });
      await settle();
    }
  };
}

test('returns focus once the control its change disabled is enabled', async () => {
  const { button, returnFocus, disable, enable } = setup();

  returnFocus.hold();
  disable();
  expect(document.activeElement).toBe(document.body);

  await enable();
  expect(document.activeElement).toBe(button);
});

test('leaves focus where the person moved it during the save', async () => {
  const { field, returnFocus, disable, enable } = setup();

  returnFocus.hold();
  disable();
  field.focus();
  await enable();

  expect(document.activeElement).toBe(field);
});

test('returns focus only once for each change', async () => {
  const { returnFocus, button, disable, enable } = setup();

  returnFocus.hold();
  disable();
  await enable();
  expect(document.activeElement).toBe(button);

  disable();
  await enable();
  expect(document.activeElement).toBe(document.body);
});

test.each<[string, (context: ReturnType<typeof setup>) => void]>([
  ['no change came from the control', () => {}],
  [
    'the hold was released',
    ({ returnFocus }) => {
      returnFocus.hold();
      returnFocus.release();
    }
  ],
  [
    'focus left before the control was disabled',
    ({ returnFocus, field }) => {
      returnFocus.hold();
      field.focus();
      field.blur();
    }
  ]
])('does not take focus when %s', async (_case, prepare) => {
  const context = setup();

  prepare(context);
  context.disable();
  await context.enable();

  expect(document.activeElement).toBe(document.body);
});
