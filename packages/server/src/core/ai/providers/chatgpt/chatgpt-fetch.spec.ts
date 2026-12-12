import { expect, test } from 'vite-plus/test';

import { chatGptFetch } from './chatgpt-fetch.ts';

const endpoint = 'https://api.example/responses';

test('sends plan-safe requests and retries once with a renewed token after refusal', async () => {
  const refused: string[] = [];
  const sent: { authorization: string | null; body: unknown }[] = [];
  const fetch = chatGptFetch(
    {
      token: async () => (refused.length ? 'renewed' : 'initial'),
      refused: (token) => {
        refused.push(token);
      }
    },
    async (_url, init) => {
      sent.push({
        authorization: new Headers(init?.headers).get('authorization'),
        body: JSON.parse(String(init?.body))
      });

      return sent.length === 1
        ? new Response(null, { status: 401 })
        : new Response('data: {"type":"response.completed","response":{}}\n\n');
    }
  );
  const user = { role: 'user', content: 'Please summarize' };
  const response = await fetch(endpoint, {
    method: 'POST',
    body: JSON.stringify({
      instructions: 'Be concise.',
      input: [{ role: 'developer', content: 'Use plain language.' }, user],
      store: true,
      temperature: 0.5,
      top_p: 0.8,
      max_output_tokens: 300
    })
  });

  expect(refused).toEqual(['initial']);
  expect(sent.map(({ authorization }) => authorization)).toEqual([
    'Bearer initial',
    'Bearer renewed'
  ]);
  expect(sent.map(({ body }) => body)).toEqual(
    Array.from({ length: 2 }, () => ({
      instructions: 'Be concise.\n\nUse plain language.',
      input: [user],
      store: false
    }))
  );
  await expect(response.text()).resolves.toContain('response.completed');
});

test.each(['response.failed', 'error', 'response.created'])(
  'rejects an incomplete stream ending in %s',
  async (type) => {
    const fetch = chatGptFetch(
      { token: async () => 'access', refused: () => {} },
      async () => new Response(`data: ${JSON.stringify({ type, response: {} })}\n\n`)
    );

    const response = await fetch(endpoint);

    await expect(response.text()).rejects.toMatchObject({ kind: 'transient' });
  }
);
