import { Injectable } from '@nestjs/common';
import { WorkflowSignal } from '@nestjs/workflows';
import type { SourceId } from '@study/contracts';

import { OnOutboxEvent } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf } from '../../core/outbox/outbox.decorators.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';

export const replyAttachmentChanged = new WorkflowSignal<boolean>('notes.reply-attachment-changed');

/** A committed source transition wakes replies waiting on that source. */
@Injectable()
export class ReplyAttachmentsWakeService {
  constructor(private readonly workflows: WorkflowControlService) {}

  @OnOutboxEvent('SourceIndexed', { subscription: 'notes/reply-source-indexed' })
  indexed(event: OutboxEventOf<'SourceIndexed'>) {
    return this.wake(event);
  }

  @OnOutboxEvent('SourceDeleted', { subscription: 'notes/reply-source-deleted' })
  deleted(event: OutboxEventOf<'SourceDeleted'>) {
    return this.wake(event);
  }

  @OnOutboxEvent('SourceProjectChanged', { subscription: 'notes/reply-source-project' })
  moved(event: OutboxEventOf<'SourceProjectChanged'>) {
    return this.wake(event);
  }

  @OnOutboxEvent('SourceProcessingFailed', { subscription: 'notes/reply-source-failed' })
  failed(event: OutboxEventOf<'SourceProcessingFailed'>) {
    return this.wake(event);
  }

  @OnOutboxEvent('SourceProcessingRequested', { subscription: 'notes/reply-source-processing' })
  queued(event: OutboxEventOf<'SourceProcessingRequested'>) {
    return this.wake(event);
  }

  @OnOutboxEvent('SourceCorrectionRequested', { subscription: 'notes/reply-source-correction' })
  corrected(event: OutboxEventOf<'SourceCorrectionRequested'>) {
    return this.wake(event);
  }

  private async wake({
    sourceId,
    eventId
  }: {
    sourceId: SourceId;
    eventId: string;
  }): Promise<void> {
    await this.workflows.signal(replyAttachmentChanged, true, {
      key: String(sourceId),
      id: eventId
    });
  }
}
