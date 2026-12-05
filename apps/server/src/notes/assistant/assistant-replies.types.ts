import type { AgentRunOptions } from '#core/ai/agent-runner.service';

/** What a reply run reports while it streams. */
export type AssistantReplyOptions = Pick<
  AgentRunOptions,
  'signal' | 'language' | 'runId' | 'onProgress' | 'onToolProgress' | 'observe' | 'attempt'
>;
