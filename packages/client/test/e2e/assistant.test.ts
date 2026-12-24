import { catalogs } from '@study/localization';
import { replyInputSchema, replyOutputSchema } from '@study/server/api';

import { test } from './harness/index.ts';

test.use({ aiEnabled: true });

const copy = catalogs.english;

const assistant = { id: 'notes.assistant', input: replyInputSchema, output: replyOutputSchema };

test('Assistant restores a saved reply and keeps new chats separate', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  setDevice
}) => {
  await study.notes.connect();
  await rpc.client.projects.create({ name: 'Cell biology' });
  const firstQuestion = 'How does condensation form clouds?';
  const firstTitle = 'Water droplets in clouds';
  const firstAnswer = `## ${firstTitle}\n\nCooling water vapor condenses into small droplets.`;
  const firstName = 'Cloud formation';
  const secondQuestion = 'What causes tides?';
  const secondAnswer = 'The Moon’s gravity is the main driver of tides.';
  const secondName = 'Causes of tides';
  const regeneratedName = 'How the Moon moves the sea';

  ai.next(assistant, {
    input: { messages: [{ role: 'user', content: firstQuestion }] },
    output: firstAnswer
  });
  study.notes.titleFromAnswer(firstQuestion, firstAnswer, firstName);
  ai.next(assistant, {
    input: { messages: [{ role: 'user', content: secondQuestion }] },
    output: secondAnswer
  });
  study.notes.titleFromAnswer(secondQuestion, secondAnswer, secondName);

  await page.goto('/assistant');
  const main = page.getByRole('main');
  const composer = main.getByRole('textbox', { name: copy.StudyChatMessage, exact: true });
  const send = main.getByRole('button', { name: copy.SendMessage, exact: true });
  const conversation = main.getByRole('log', { name: copy.Assistant, exact: true });
  const firstReply = conversation.getByRole('heading', { name: firstTitle, exact: true });

  await composer.fill(firstQuestion);
  await send.click();
  await expect(firstReply).toBeVisible();
  await expect(main.getByRole('button', { name: copy.CopyText, exact: true })).toBeVisible();

  const chats = page.getByRole('navigation', { name: copy.AssistantChats, exact: true });
  const firstChat = chats.getByRole('button', { name: firstName });
  const secondChat = chats.getByRole('button', { name: regeneratedName });

  await expect(firstChat).toBeVisible();

  await page.reload();
  await expect(conversation.getByText(firstQuestion, { exact: true })).toBeVisible();
  await expect(firstReply).toBeVisible();

  await expectScreenshot('reopened-chat', {
    ready: () => expect(firstChat).toHaveAttribute('aria-current', 'page')
  });
  // The desktop workspace docks Details beside the conversation, so its actions are at hand.
  await page.getByRole('button', { name: copy.AssistantNewChat, exact: true }).click();
  await expect(main.getByRole('heading', { name: copy.StudyChatEmptyTitle })).toBeVisible();
  await expect(firstReply).toBeHidden();
  await expect(composer).toBeEmpty();
  await composer.fill(secondQuestion);
  await send.click();
  const secondReply = main.getByText(secondAnswer, { exact: true });

  await expect(secondReply).toBeVisible();
  await expect(chats.getByRole('button', { name: secondName })).toBeVisible();
  await expect(firstReply).toBeHidden();
  await expect(firstChat).not.toHaveAttribute('aria-current', 'page');
  await firstChat.press('Enter');
  await expect(firstChat).toHaveAttribute('aria-current', 'page');
  await expect(firstChat).toBeFocused();
  await expect(firstReply).toBeVisible();
  await expect(secondReply).toBeHidden();

  study.notes.titleFromAnswer(secondQuestion, secondAnswer, regeneratedName, secondName);
  await chats.getByRole('button', { name: secondName }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: copy.RegenerateTitle, exact: true }).click();
  await expect(secondChat).toBeVisible();
  await expect(firstChat).toHaveAttribute('aria-current', 'page');

  // On a phone the chats sit in the navigation drawer, which closes on the chosen chat.
  await setDevice('phone');
  await main.getByRole('button', { name: copy.ToggleSidebar, exact: true }).click();
  await secondChat.click();
  await expect(chats).toBeHidden();
  await expect(secondReply).toBeVisible();
});
