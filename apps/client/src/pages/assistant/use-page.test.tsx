import { fireEvent, screen, waitFor } from '@testing-library/react';

import type { AssistantHarness } from '#client/test/assistant.tsx';
import { test } from '#client/test/scenarios.tsx';

let mount: AssistantHarness['mountAssistant'];

test.beforeEach(({ assistant }) => {
  mount = assistant.mountAssistant;
});

test('does not send during input-method composition or dismiss on Escape', async ({ expect }) => {
  await mount();
  const input = await screen.findByRole('textbox', { name: 'Message' });

  await waitFor(() => expect(input).toBeEnabled());

  fireEvent.change(input, { target: { value: '日本語' } });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  expect(input).toHaveValue('日本語');
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.getByRole('heading', { name: 'New chat' })).toBeInTheDocument();
});
