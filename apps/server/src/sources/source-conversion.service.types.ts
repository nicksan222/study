import type { Type } from '@nestjs/common';
import type { StaticMessageKey } from '@study/localization';

import type { AgentBase, AgentInput, AgentOutput } from '../core/ai/agent.base.ts';

export type ConversionInput = { kind: 'text'; text: string } | { kind: 'pdf'; bytes: Uint8Array };

/** Runs a conversion agent for the caller, which owns cancellation and progress. */
export type ConversionContext = {
  generate: <A extends AgentBase>(agent: Type<A>, input: AgentInput<A>) => Promise<AgentOutput<A>>;
};

export type ConversionStrategyDescription = {
  id: string;
  label: StaticMessageKey;
  supportedInputs: ConversionInput['kind'][];
};
