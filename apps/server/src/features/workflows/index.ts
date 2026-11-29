/** @file Exposes workflow queries, cancellation and retirement to other features. */

export { cancelCorrelatedExecutions, interruptRetiredExecutions } from './service/cancellation.ts';
export { correlatedExecutions, executionInTransaction } from './service/executions.ts';
export { Workflows } from './service/index.ts';
export {
  retireCorrelations,
  scrubRetiredCorrectionInputs,
  scrubRetiredCorrelations
} from './service/retirement.ts';
