import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { definePrimitive } from '@ui-sdk/core';
import { settle } from '@ui-sdk/core/testing';
import { usePart, usePrimitive } from '@ui-sdk/react/primitive';
import { expect, test } from 'vite-plus/test';

import { createReturnFocus } from './return-focus.primitive.ts';

const saveButton = definePrimitive({
  name: 'test-save-button',
  options: { disabled: 'boolean' },
  state: (_options: { disabled?: boolean }) => ({}),
  api: (context) => createReturnFocus(context, { target: () => context.element('root') }),
  slots: (slot) => ({
    root: slot({
      on: {
        click: (_event, { api }) => api.hold(),
        keydown: (event, { api }) => {
          if (event.key === 'Escape') api.release();
        },
        focusout: (event, { api }) => api.focusout(event)
      }
    })
  })
});

function SaveButton({ disabled }: { disabled: boolean }) {
  const button = usePrimitive(saveButton, { disabled });

  return usePart(button, 'root', {}, { disabled, children: 'Save' }, 'button');
}

/** Renders a Save button, which is disabled while it saves, beside a Notes field. */
function renderForm() {
  const form = (saving: boolean) => (
    <>
      <SaveButton disabled={saving} />
      <input aria-label="Notes" />
    </>
  );
  const { rerender } = render(form(false));
  const save = screen.getByRole('button', { name: 'Save' });

  return {
    user: userEvent.setup(),
    save,
    notes: screen.getByRole('textbox', { name: 'Notes' }),
    startSaving() {
      rerender(form(true));
      // Browsers drop focus from a disabled button, but jsdom keeps it.
      act(() => save.blur());
    },
    async finishSaving() {
      rerender(form(false));
      await act(settle);
    }
  };
}

test('focus returns to the button once its save finishes', async () => {
  const { user, save, startSaving, finishSaving } = renderForm();

  await user.click(save);
  startSaving();
  expect(save).not.toHaveFocus();

  await finishSaving();
  expect(save).toHaveFocus();
});

test('focus stays where the person moved it during the save', async () => {
  const { user, save, notes, startSaving, finishSaving } = renderForm();

  await user.click(save);
  startSaving();
  await user.click(notes);
  await finishSaving();
  expect(notes).toHaveFocus();
});

test('focus does not return after a save the button did not start', async () => {
  const { save, startSaving, finishSaving } = renderForm();

  save.focus();
  startSaving();
  await finishSaving();
  expect(save).not.toHaveFocus();
});

test('focus returns only once for each press', async () => {
  const { user, save, startSaving, finishSaving } = renderForm();

  await user.click(save);
  startSaving();
  await finishSaving();
  startSaving();
  await finishSaving();
  expect(save).not.toHaveFocus();
});

test('focus does not return if it left before the save began', async () => {
  const { user, save, notes, startSaving, finishSaving } = renderForm();

  await user.click(save);
  await user.click(notes);
  notes.blur();
  startSaving();
  await finishSaving();
  expect(save).not.toHaveFocus();
});

test('focus does not return once the hold is released', async () => {
  const { user, save, startSaving, finishSaving } = renderForm();

  await user.click(save);
  await user.keyboard('{Escape}');
  startSaving();
  await finishSaving();
  expect(save).not.toHaveFocus();
});
