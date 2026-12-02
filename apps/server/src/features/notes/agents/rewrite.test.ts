/** @file Verifies rewrite prompts keep captured note targets apart from the task directive. */

import { test } from '@study/testing';

import { rewriteAgent } from './rewrite.ts';

test.unit.stable(
  'rewrite prompts end with one task directive right after the captured target',
  ({ expect }) => {
    const messages = [
      { role: 'user' as const, content: 'Earlier context' },
      { role: 'assistant' as const, content: 'The requested target' }
    ];
    const cases = [
      { origin: 'improve', instruction: null, preferences: {}, task: 'Task: improve. ' },
      { origin: 'summarize', instruction: null, preferences: {}, task: 'Task: summarize. ' },
      {
        origin: 'instruction',
        instruction: 'Keep qualifiers',
        preferences: { language: 'italian', detail: 'brief' },
        task: 'Task: instruction. Keep qualifiers\nPreferences: {"language":"italian","detail":"brief"}'
      }
    ] as const;

    for (const { task, ...input } of cases) {
      const prompt = rewriteAgent.prompt({ messages, ...input });

      expect(prompt.slice(0, -1)).toStrictEqual(messages);
      expect(prompt.at(-1)).toStrictEqual({ role: 'user', content: task });
    }
  }
);
