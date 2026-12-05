import type { citations } from '#core/database/index';

import type { PublishReplyInput } from '../dto/reply-inputs.dto.ts';
import type { RunSelectionContext } from '../entities/note-context.entity.ts';

export type ReplyCitation = PublishReplyInput['citations'][number];

export type SelectedInput = RunSelectionContext['inputs'][number];

export type ReceiptCitation<Field extends keyof typeof citations.$inferSelect> = Pick<
  typeof citations.$inferSelect,
  Field
>;
