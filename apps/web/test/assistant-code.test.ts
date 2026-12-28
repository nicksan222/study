import { expect, test } from 'playwright/test';
import type { BrowserContext, Page, Route } from 'playwright/test';

import { copy, finishSetup } from './setup';

const model = 'meta/muse-ember-1.1:free';

const code = `await study.projects.create({ name: 'Physics' });
const { items } = await study.projects.list({ limit: 10 });
return items.map(({ name }) => name);`;

const reply = 'Physics is ready.';

type Delta = {
  readonly role: 'assistant';
  readonly content?: string;
  readonly tool_calls?: readonly unknown[];
};

const runCode: Delta = {
  role: 'assistant',
  tool_calls: [
    {
      index: 0,
      id: 'call-1',
      type: 'function',
      function: { name: 'run_code', arguments: JSON.stringify({ code }) }
    }
  ]
};

/** One streamed answer in the chat protocol the provider speaks. */
function streamed(delta: Delta) {
  const reason = delta.tool_calls ? 'tool_calls' : 'stop';
  const chunk = (body: object) =>
    `data: ${JSON.stringify({ id: 'answer', object: 'chat.completion.chunk', created: 1, model, ...body })}\n\n`;

  return [
    chunk({ choices: [{ index: 0, delta, finish_reason: null }] }),
    chunk({ choices: [{ index: 0, delta: {}, finish_reason: reason }] }),
    'data: [DONE]\n\n'
  ].join('');
}

type ChatRequest = {
  readonly tools?: readonly { readonly function: { readonly name: string } }[];
  readonly messages: readonly { readonly role: string; readonly content: unknown }[];
};

/** Stands in for the provider: signs in at once, asks to run the code, then answers. */
async function routeProvider(context: BrowserContext) {
  const results: unknown[] = [];

  const answer = (route: Route) => {
    const request: ChatRequest = route.request().postDataJSON();
    const result = request.messages.find(({ role }) => role === 'tool');
    const canRunCode = request.tools?.some((tool) => tool.function.name === 'run_code');

    if (result) results.push(result.content);

    return route.fulfill({
      contentType: 'text/event-stream',
      body: streamed(canRunCode && !result ? runCode : { role: 'assistant', content: reply })
    });
  };

  await context.route('https://openrouter.ai/**', (route) => {
    const url = new URL(route.request().url());

    switch (url.pathname) {
      case '/auth': {
        const callback = new URL(url.searchParams.get('callback_url')!);

        callback.searchParams.set('code', 'granted');

        return route.fulfill({ status: 302, headers: { location: callback.href } });
      }
      case '/api/v1/auth/keys':
        return route.fulfill({ json: { key: 'granted-key', user_id: 'student' } });
      case '/api/v1/models':
        return route.fulfill({
          json: {
            data: [{ id: model, created: 1, supported_parameters: ['tools', 'structured_outputs'] }]
          }
        });
      case '/api/v1/chat/completions':
        return answer(route);
    }

    return route.fulfill({ json: { data: [] } });
  });

  return results;
}

async function signIn(page: Page) {
  await page.goto('settings');
  await page.getByRole('button', { name: copy.AiSettingsTitle, exact: true }).click();
  await page.getByRole('combobox', { name: copy.AiSettingsProvider, exact: true }).click();
  await page.getByRole('option', { name: copy.AiSettingsOpenRouterAccount, exact: true }).click();
  await page.getByRole('button', { name: 'Sign in to OpenRouter', exact: true }).click();
  await expect(page.getByRole('button', { name: copy.AiSettingsSignOut })).toBeVisible();
}

test('The Assistant runs its code in the browser and changes data', async ({ page, context }) => {
  const results = await routeProvider(context);

  await page.goto('notes');
  await finishSetup(page);
  await signIn(page);
  await page.goto('assistant');

  const message = page.getByRole('textbox', { name: copy.StudyChatMessage, exact: true });

  await message.fill('Create a Physics subject.');
  await message.press('Enter');

  await expect(
    page.getByRole('article', { name: copy.Assistant }).getByText(reply, { exact: true })
  ).toBeVisible();
  expect(results).toEqual([expect.stringContaining('Physics')]);
});
