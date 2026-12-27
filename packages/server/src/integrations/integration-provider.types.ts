/** Independent capabilities keep provider code separate from Study's execution and storage. */
import type { Document } from '@study/server/api';

import type { IntegrationInput, IntegrationPlan } from './entities/integration-plan.entity.ts';
import type { IntegrationSource } from './entities/integration-provider.entity.ts';

type ImportCapability = {
  /** What the person picks: a folder the app keeps, or one file that it exports. */
  readonly source: IntegrationSource;
  plan(input: IntegrationInput): IntegrationPlan;
};

type ExportCapability = {
  encode(input: readonly { key: string; title: string; document: Document }[]): IntegrationInput;
};

export type IntegrationAdapter = {
  readonly id: string;
  readonly capabilities: {
    readonly import?: ImportCapability;
    readonly export?: ExportCapability;
  };
};
