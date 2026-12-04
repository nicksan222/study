/** Independent capabilities keep provider code separate from Study's execution and storage. */
import type { Document, IntegrationInput, IntegrationPlan } from '@study/contracts';

export type ImportCapability = {
  plan(input: IntegrationInput): IntegrationPlan;
};

export type ExportCapability = {
  encode(input: readonly { key: string; title: string; document: Document }[]): IntegrationInput;
};

export type IntegrationProvider = {
  readonly id: string;
  readonly capabilities: {
    readonly import?: ImportCapability;
    readonly export?: ExportCapability;
  };
};
