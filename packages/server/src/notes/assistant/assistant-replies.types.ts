import type { AgentRunOptions } from '#core/ai';

/** What a reply run reports while it streams. */
export type AssistantReplyOptions = Pick<
  AgentRunOptions,
  'signal' | 'language' | 'runId' | 'onProgress' | 'onToolProgress' | 'observe' | 'attempt'
>;
