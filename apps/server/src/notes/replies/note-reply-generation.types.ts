import type { PublishReplyInput } from '../dto/reply-inputs.dto.ts';
import type { ReplySnapshot } from '../entities/reply.entity.ts';

type Citation = PublishReplyInput['citations'][number];

export type Reference = Pick<Citation, 'sourceId' | 'input' | 'selectedRange' | 'documentId'>;

export type Attachment = ReplySnapshot['messages'][number]['attachments'][number];
