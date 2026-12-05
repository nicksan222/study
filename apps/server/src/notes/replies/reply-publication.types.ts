import type { PublishReplyInput, RunSelectionContext } from '@study/contracts';

import type { citations } from '../../core/database/index.ts';

export type ReplyCitation = PublishReplyInput['citations'][number];

export type SelectedInput = RunSelectionContext['inputs'][number];

export type ReceiptCitation<Field extends keyof typeof citations.$inferSelect> = Pick<
  typeof citations.$inferSelect,
  Field
>;
