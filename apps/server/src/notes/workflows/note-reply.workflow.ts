import { Injectable } from '@nestjs/common';
import { Workflow, WorkflowClient } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import {
  configurationWaitReasonSchema,
  NoteMode,
  publishReplyInputSchema,
  selectionReferenceKey,
  StudyError
} from '@study/contracts';
import type { PublishReplyInput, ReplySnapshot, SourceId } from '@study/contracts';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import type { AgentRunOptions } from '../../core/ai/agent-runner.service.ts';
import { createEvidenceCatalog } from '../../core/ai/context-preparation/evidence.ts';
import { eventOf, OnOutboxEvent, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { AgentProgressService } from '../../core/workflows/agent-progress.service.ts';
import type { AgentRunOwner } from '../../core/workflows/agent-progress.service.ts';
import { parseStored, stringify } from '../../core/workflows/schema-json.service.ts';
import { exhausted, outcome, settled } from '../../core/workflows/step-outcome.ts';
import type { StepOutcome } from '../../core/workflows/step-outcome.ts';
import { WorkflowConfigurationService } from '../../core/workflows/workflow-configuration.service.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import type { ConversionContext } from '../../sources/sources.service.ts';
import { NotebookReplyAgent, RewriteNoteAgent } from '../agents/notebook-reply.agent.ts';
import { AssistantRepliesService } from '../assistant-replies.service.ts';
import { noteReplySubscription } from '../note-replies.service.ts';
import { NotesService } from '../notes.service.ts';

type ReplyEvent = OutboxEventOf<'NoteGenerationRequested'>;

type CitationReference = Omit<
  PublishReplyInput['citations'][number],
  'marker' | 'blockOrdinal' | 'quote'
>;

const sourceSettled = 'notes.reply.source-settled';

const generationStep = 'generate-reply';

const publicationStep = 'publish-reply';

const failureStep = 'settle-failed-reply';

@StartsOn('NoteGenerationRequested', {
  subscription: noteReplySubscription,
  emits: ['NoteTitleRequested']
})
@Workflow('notes.reply')
export class NoteReplyWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly notes: NotesService,
    private readonly agents: AgentRunner,
    private readonly assistant: AssistantRepliesService,
    private readonly sources: SourcesService,
    private readonly settings: SettingsService,
    private readonly progress: AgentProgressService,
    private readonly configuration: WorkflowConfigurationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input);

    if (event.type !== 'NoteGenerationRequested' || event.requestId !== event.correlationId)
      throw new StudyError('invalid_input', 'Reply event identity mismatch');

    const ready = await this.waitForAttachments(ctx, event);
    const generated = ready.ok ? await this.generateWhenConfigured(ctx, event) : ready;
    const published = generated.ok
      ? await ctx
          .step(publicationStep, ({ attempt }) =>
            outcome(() =>
              String(
                this.notes.publishReply(parseStored(publishReplyInputSchema, generated.value), {
                  instanceId: ctx.workflowId,
                  step: publicationStep,
                  attempt,
                  eventId: event.eventId
                })
              )
            )
          )
          .catch(exhausted)
      : generated;

    if (!published.ok)
      await ctx.step(failureStep, ({ attempt }) =>
        this.notes.settleReplyFailure(event, published.kind, {
          instanceId: ctx.workflowId,
          step: failureStep,
          attempt
        })
      );

    return settled(published);
  }

  private async generateWhenConfigured(
    ctx: WorkflowContext,
    event: ReplyEvent
  ): Promise<StepOutcome<string>> {
    for (let run = 1; ; run++) {
      const step = run === 1 ? generationStep : `${generationStep}/${run}`;
      const revision = await ctx.step(`configuration/${run}`, () => this.configuration.revision());
      const generated = await ctx
        .step(
          step,
          async ({ signal, attempt }) => {
            const result = await outcome(async () =>
              stringify(
                await this.generate(event, signal, { instanceId: ctx.workflowId, step, attempt })
              )
            );

            signal.throwIfAborted();

            return result;
          },
          { retry: { attempts: 4 } }
        )
        .catch(exhausted);

      if (generated.ok) return generated;

      const reason = configurationWaitReasonSchema.safeParse(generated.kind);

      if (!reason.success) return generated;

      await this.configuration.wait(ctx, `wait-for-configuration/${run}`, reason.data, revision);
    }
  }

  private async waitForAttachments(ctx: WorkflowContext, event: ReplyEvent) {
    for (let round = 0; ; round++) {
      const pending = await ctx
        .step(`read-attachments/${round}`, () =>
          outcome(() =>
            this.notes.replyReadiness(event).map(({ sourceId, requestId, inputRevision }) => ({
              sourceId: String(sourceId),
              requestId,
              inputRevision: String(inputRevision)
            }))
          )
        )
        .catch(exhausted);

      if (!pending.ok) return pending;

      if (!pending.value.length) break;

      const distinct = new Map(pending.value.map((part) => [part.sourceId, part]));
      const waits = Object.fromEntries(
        [...distinct].map(([sourceId, part]) => [
          sourceId,
          ctx.signalWait<SourceSignal>(sourceSettled, {
            key: sourceId,
            match: (signal) =>
              signal.kind === 'invalidated' ||
              (signal.kind === 'settled'
                ? signal.requestId === part.requestId
                : signal.requestId !== part.requestId &&
                  BigInt(signal.revision) >= BigInt(part.inputRevision))
          })
        ])
      );

      await ctx.waitForAny(`wait-attachments/${round}`, waits);
    }

    return ctx
      .step('seal-attachments', () =>
        outcome(() => {
          this.notes.sealReplyAttachments(event);
        })
      )
      .catch(exhausted);
  }

  private async generate(
    event: ReplyEvent,
    signal: AbortSignal,
    owner: AgentRunOwner
  ): Promise<PublishReplyInput> {
    const snapshot = this.eventSnapshot(event);
    const options = {
      signal,
      maxRetries: 0,
      attempt: owner.attempt,
      observe: (value: Parameters<AgentProgressService['observe']>[1]) =>
        this.progress.observe(owner, value)
    };
    const mode = this.notes.noteMode(snapshot.noteId);

    if (snapshot.generation?.conversion)
      return this.convert(snapshot, {
        generate: (agent, input) =>
          this.agents.run(agent, input, { ...options, recordInput: false })
      });

    if (mode === NoteMode.Assistant) {
      const memory = await this.assistant.prepareContext(snapshot, signal);
      const text = await this.assistant.reply(snapshot, memory, options);

      return { requestId: snapshot.requestId, text, citations: [] };
    }

    return this.generateNotebookReply(snapshot, options);
  }

  private eventSnapshot(event: ReplyEvent): ReplySnapshot {
    const snapshot = this.notes.requireReplySnapshot(event);
    const origin = snapshot.generation?.origin;
    const operation = !origin || origin === 'answer' ? 'reply' : 'rewrite';

    if (
      snapshot.noteId !== event.noteId ||
      snapshot.messageId !== event.messageId ||
      snapshot.versionId !== event.versionId ||
      operation !== event.operation ||
      snapshot.pendingAttachments?.length
    )
      throw new StudyError('invalid_input', 'Reply event identity mismatch');

    return snapshot;
  }

  private async generateNotebookReply(
    snapshot: ReplySnapshot,
    options: AgentRunOptions
  ): Promise<PublishReplyInput> {
    const catalog = this.catalog(snapshot);
    const captured = snapshot.context?.preferences ?? {};
    const preferences = {
      ...captured,
      detail: captured.detail ?? this.settings.workspacePreferences().defaultAiDetail
    };
    const text = await this.runNotebookAgent(snapshot, preferences, {
      ...options,
      searchSources: (query) => catalog.search(query)
    });
    const citations = catalog
      .citations(text)
      .map(({ reference, ...citation }) => ({ ...citation, ...reference }));

    return { requestId: snapshot.requestId, text, citations };
  }

  private runNotebookAgent(
    snapshot: ReplySnapshot,
    preferences: NonNullable<ReplySnapshot['context']>['preferences'],
    options: AgentRunOptions
  ): Promise<string> {
    const generation = snapshot.generation;
    const origin = generation?.origin;
    const messages = snapshot.messages.map(({ role, text }) => ({ role, content: text }));

    if (origin === 'improve' || origin === 'summarize' || origin === 'instruction')
      return this.agents.run(
        RewriteNoteAgent,
        {
          messages,
          origin,
          instruction: generation!.instruction,
          preferences
        },
        options
      );

    messages.push({
      role: 'user',
      content:
        (snapshot.context?.instruction ?? '') + '\nPreferences: ' + JSON.stringify(preferences)
    });

    return this.agents.run(NotebookReplyAgent, { messages }, options);
  }

  private catalog(
    snapshot: ReplySnapshot
  ): ReturnType<typeof createEvidenceCatalog<CitationReference>> {
    const catalog = createEvidenceCatalog<CitationReference>([]);

    for (const selected of snapshot.context?.inputs ?? [])
      for (const [index, excerpt] of selected.excerpts.entries())
        catalog.addDocument({
          key: `selection:${selectionReferenceKey(selected.input)}:${index}`,
          name: selected.name,
          reference: {
            input: selected.input,
            sourceId: selected.input.kind === 'source' ? selected.input.sourceId : null,
            selectedRange: { blockId: excerpt.blockId, start: excerpt.start, end: excerpt.end },
            documentId: selected.snapshotId
          },
          blocks: [{ text: excerpt.text, blockOrdinal: excerpt.blockOrdinal }]
        });

    for (const { sourceId, revision, snapshotId, sourceName } of snapshot.messages.flatMap(
      (message) => message.attachments
    )) {
      const { document } = this.sources.extraction({ sourceId, revision, snapshotId });

      catalog.addDocument({
        key: `${sourceId}:${revision}:${snapshotId}`,
        name: sourceName,
        reference: {
          sourceId,
          input: { kind: 'source', sourceId, revision, snapshotId },
          documentId: snapshotId
        },
        blocks: document.blocks.map(({ text }, blockOrdinal) => ({ text, blockOrdinal }))
      });
    }

    return catalog;
  }

  private async convert(
    snapshot: ReplySnapshot,
    context: ConversionContext
  ): Promise<PublishReplyInput> {
    const conversion = snapshot.generation!.conversion!;
    const strategy = this.sources.conversionStrategy(conversion.strategyId);
    const message = snapshot.messages.find(
      ({ versionId }) => versionId === conversion.baseVersionId
    );

    if (!message) throw new StudyError('invalid_input', 'Conversion input is unavailable');

    const parts: string[] = [];
    const append = (document: { blocks: { text: string }[] }) =>
      parts.push(document.blocks.map(({ text }) => text).join('\n\n'));

    if (message.text.trim() && strategy.supportedInputs.includes('text'))
      append(
        await this.sources.convertDocument(
          strategy.id,
          { kind: 'text', text: message.text },
          context
        )
      );

    for (const attachment of message.attachments) {
      const original = this.sources.exportRevision(attachment);

      if (original.mime !== 'application/pdf' || !strategy.supportedInputs.includes('pdf'))
        continue;

      const extracted = this.sources.extraction(attachment);

      append(
        extracted.document.meta.provider === strategy.id
          ? extracted.document
          : await this.sources.convertDocument(
              strategy.id,
              { kind: 'pdf', bytes: original.bytes },
              context
            )
      );
    }

    const text = parts.filter((part) => part.trim()).join('\n\n');

    if (!text.trim() || [...text].length > 100_000)
      throw new StudyError('invalid_input', 'Conversion returned empty or oversized text');

    return { requestId: snapshot.requestId, text, citations: [] };
  }
}

type SourceSignal = {
  kind: 'settled' | 'replaced' | 'invalidated';
  requestId: string;
  revision: string;
};

/** A source event only wakes the run. The reply checks the committed source state before sealing. */
@Injectable()
export class ReplyAttachmentSignals {
  constructor(private readonly client: WorkflowClient) {}

  @OnOutboxEvent('SourceIndexed', { subscription: 'notes/reply-source-indexed' })
  indexed(event: OutboxEventOf<'SourceIndexed'>) {
    return this.signal(event, 'settled', event.correlationId);
  }

  @OnOutboxEvent('SourceProcessingFailed', { subscription: 'notes/reply-source-failed' })
  failed(event: OutboxEventOf<'SourceProcessingFailed'>) {
    return this.signal(event, 'settled', event.requestId);
  }

  @OnOutboxEvent('SourceProcessingRequested', { subscription: 'notes/reply-source-replaced' })
  replaced(event: OutboxEventOf<'SourceProcessingRequested'>) {
    return this.signal(event, 'replaced', event.requestId);
  }

  @OnOutboxEvent('SourceCorrectionRequested', { subscription: 'notes/reply-source-corrected' })
  corrected(event: OutboxEventOf<'SourceCorrectionRequested'>) {
    return this.signal(event, 'replaced', event.requestId);
  }

  @OnOutboxEvent('SourceDeleted', { subscription: 'notes/reply-source-deleted' })
  deleted(event: OutboxEventOf<'SourceDeleted'>) {
    return this.signal(event, 'invalidated', '');
  }

  @OnOutboxEvent('SourceProjectChanged', { subscription: 'notes/reply-source-project' })
  moved(event: OutboxEventOf<'SourceProjectChanged'>) {
    return this.signal(event, 'invalidated', '');
  }

  private signal(
    event: { eventId: string; sourceId: SourceId; inputVersion: bigint | number },
    kind: SourceSignal['kind'],
    requestId: string
  ) {
    return this.client.signal<SourceSignal>(
      sourceSettled,
      {
        kind,
        requestId,
        revision: String(event.inputVersion)
      },
      { id: event.eventId, key: String(event.sourceId) }
    );
  }
}
