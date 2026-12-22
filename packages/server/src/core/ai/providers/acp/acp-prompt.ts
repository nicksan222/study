import type { ContentBlock } from '@agentclientprotocol/sdk/unstable';
import type { LanguageModel } from 'ai';

import { StudyError } from '#api/errors';

import type { ToolAnswer } from './tool-server.ts';

type ModelV4 = Extract<LanguageModel, { readonly specificationVersion: 'v4' }>;

export type CallOptions = Parameters<ModelV4['doStream']>[0];

type Message = CallOptions['prompt'][number];

type UserPart = Extract<Message, { role: 'user' }>['content'][number];

type ToolPart = Extract<Message, { role: 'tool' }>['content'][number];

type ToolOutput = Extract<ToolPart, { type: 'tool-result' }>['output'];

export function systemText(prompt: CallOptions['prompt']): string {
  return prompt.flatMap((part) => (part.role === 'system' ? [part.content] : [])).join('\n\n');
}

function userBlock(part: UserPart): ContentBlock {
  if (part.type === 'text') return { type: 'text', text: part.text };

  throw new StudyError('unsupported', 'This agent connection accepts only text');
}

/** The conversation so far as prompt content. An agent session starts empty, so earlier turns are quoted. */
export function promptBlocks(prompt: CallOptions['prompt']): ContentBlock[] {
  const messages = prompt.filter((message) => message.role !== 'system');
  const quoted = messages.length > 1;

  return messages.flatMap((message): ContentBlock[] => {
    if (message.role === 'user')
      return [
        ...(quoted ? [{ type: 'text' as const, text: 'User:' }] : []),
        ...message.content.map(userBlock)
      ];

    if (message.role === 'assistant')
      return message.content.flatMap((part) =>
        part.type === 'text' ? [{ type: 'text' as const, text: `Assistant: ${part.text}` }] : []
      );

    return [];
  });
}

function toolAnswer(output: ToolOutput): ToolAnswer {
  switch (output.type) {
    case 'text':
      return { text: output.value, isError: false };

    case 'error-text':
      return { text: output.value, isError: true };

    case 'json':
      return { text: JSON.stringify(output.value), isError: false };

    case 'error-json':
      return { text: JSON.stringify(output.value), isError: true };

    case 'execution-denied':
      return { text: output.reason ?? 'The call was refused', isError: true };

    default:
      throw new StudyError('unsupported', 'This agent connection accepts only text');
  }
}

/** Results of the tool calls that ended the previous step, by call. */
export function toolAnswers(prompt: CallOptions['prompt']): Map<string, ToolAnswer> {
  const last = prompt.at(-1);

  return new Map(
    last?.role === 'tool'
      ? last.content.flatMap((part) =>
          part.type === 'tool-result' ? [[part.toolCallId, toolAnswer(part.output)] as const] : []
        )
      : []
  );
}
