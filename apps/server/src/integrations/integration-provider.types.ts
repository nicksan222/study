/** Independent capabilities keep provider code separate from Study's execution and storage. */
import type { Document } from '@study/server/api';

import type { IntegrationInput, IntegrationPlan } from './entities/integration-plan.entity.ts';

type ImportCapability = {
  plan(input: IntegrationInput): IntegrationPlan;
};

type ExportCapability = {
  encode(input: readonly { key: string; title: string; document: Document }[]): IntegrationInput;
};

export type IntegrationProvider = {
  readonly id: string;
  readonly capabilities: {
    readonly import?: ImportCapability;
    readonly export?: ExportCapability;
  };
};
