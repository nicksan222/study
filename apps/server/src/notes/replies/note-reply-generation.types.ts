import type { PublishReplyInput, ReplySnapshot } from '@study/contracts';

type Citation = PublishReplyInput['citations'][number];

export type Reference = Pick<Citation, 'sourceId' | 'input' | 'selectedRange' | 'documentId'>;

export type Attachment = ReplySnapshot['messages'][number]['attachments'][number];
