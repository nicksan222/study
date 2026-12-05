import { expect, test } from 'vite-plus/test';

import { defaultPreferences } from '../../ai.tokens.ts';
import { ChatGptLanguageModel } from './chatgpt-model.ts';

test('collects the response text, model identity and token counts from streamed events', async () => {
  const response = { id: 'response', created_at: 1, model: 'fixture' };
  const message = { type: 'message', id: 'message', role: 'assistant', content: [] };
  const events = [
    { type: 'response.created', response },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...message, status: 'in_progress' }
    },
    ...['one', ' two'].map((delta) => ({
      type: 'response.output_text.delta',
      item_id: 'message',
      output_index: 0,
      content_index: 0,
      delta
    })),
    {
      type: 'response.output_item.done',
      output_index: 0,
      item: {
        ...message,
        status: 'completed',
        content: [{ type: 'output_text', text: 'one two', annotations: [] }]
      }
    },
    {
      type: 'response.completed',
      response: {
        ...response,
        status: 'completed',
        usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 }
      }
    }
  ];
  const model = new ChatGptLanguageModel(
    'medium',
    { token: async () => 'access', refused: () => {} },
    defaultPreferences,
    'https://api.example',
    async () =>
      new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
        headers: { 'content-type': 'text/event-stream' }
      })
  );
  const result = await model.doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'count' }] }]
  });

  expect(result.content).toEqual([{ type: 'text', text: 'one two' }]);
  expect(result.response).toMatchObject({ id: 'response', modelId: 'fixture' });
  expect(result.usage).toMatchObject({ inputTokens: { total: 3 }, outputTokens: { total: 2 } });
});
