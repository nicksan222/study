/** Note-side coordination of page generation, page proposals and notebook study evidence. */
import { Injectable } from '@nestjs/common';
import { authoredPageInputLimit, blockIdSchema, createBlock, StudyError } from '@study/contracts';
import type {
  ApplyProposalInput,
  CaptureStudyEvidenceInput,
  ContentInput,
  KeepProposalInput,
  PageTransformContext,
  PageVersionId,
  ProjectId,
  ProposalOutcome,
  ResolvedContentInput,
  StudyNotesRequest,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot,
  RunSelectionContext,
  TransformSuggestionInput,
  WorkflowEvent
} from '@study/contracts';

import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { encodeEvent } from '../core/outbox/event-codec.ts';
import { triggeredExecutionId } from '../core/outbox/outbox-dispatcher.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import type { TransformRetry } from '../pages/pages.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { NoteContextService } from './note-context.service.ts';
import { NotesRepository, requireNote } from './notes.repository.ts';
import {
  TransformSuggestionWorkflow,
  transformSuggestionSubscription
} from './workflows/transform-suggestion.workflow.ts';

type NoteStudyEvidence = Extract<ContentInput, { kind: 'note' }>;

type TransformSuggestionRequested = Extract<
  WorkflowEvent,
  { type: 'TransformSuggestionRequested' }
>;

type DocumentInput = Exclude<StudyNotesRequest['inputs'][number], { kind: 'note' }>;

type ContextInput = PageTransformContext['inputs'][number];

type ContextMessage = PageTransformContext['messages'][number];

/** Combined study evidence is bounded so one generation reads a reviewable amount of text. */
const studyEvidenceLimit = 200_000;

const pageChanges = ['notes', 'pages'] as const;

/** Captured evidence without the identity of the capture itself. */
function evidence(context: RunSelectionContext): string {
  return JSON.stringify(
    {
      selectionRevision: context.selectionRevision,
      includedNotes: context.includedNotes,
      messages: context.messages,
      inputs: context.inputs
    },
    (_, value: unknown) => (typeof value === 'bigint' ? String(value) : value)
  );
}

@Injectable()
export class NotePagesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly pages: PagesService,
    private readonly sources: SourcesService,
    private readonly context: NoteContextService,
    private readonly control: WorkflowControlService
  ) {}

  generateStudyNotes(input: StudyNotesRequest): TransformSnapshot {
    return this.database.transaction(pageChanges, (tx) => {
      const { created, request } = this.pages.requestStudyNotesInTransaction(tx, input);

      if (created) this.studyNotesContextIn(tx, request, true);

      return request;
    });
  }

  studyNotesContext(input: TransformKey): PageTransformContext {
    return this.database.read((tx) =>
      this.studyNotesContextIn(tx, this.pages.transformInTransaction(tx, input))
    );
  }

  /** Publishes generated study notes; `owner` fences the write to a live workflow attempt. */
  publishStudyNotes(input: TransformPublication, owner?: AgentRunOwner): PageVersionId {
    return this.database.transaction(pageChanges, (tx) => {
      if (owner) this.retirement.assertActive(tx, owner);

      const request = this.pages.transformInTransaction(tx, input);
      const context =
        request.resultVersionId === null ? this.studyNotesContextIn(tx, request) : undefined;

      return this.pages.publishTransformInTransaction(tx, context, input);
    });
  }

  requestPageTransform(input: TransformRequest): TransformSnapshot {
    return this.database.transaction(pageChanges, (tx) =>
      this.pages.requestTransformInTransaction(
        tx,
        this.context.readCapturedContext(tx, input.contextRequestId),
        input
      )
    );
  }

  pageTransformContext(input: TransformKey): PageTransformContext {
    return this.database.read((tx) => {
      const request = this.pages.transformInTransaction(tx, input);
      const context = this.context.readCapturedContext(tx, request.contextRequestId);

      if (request.cancelled || context.instruction !== request.instruction)
        throw new StudyError('cancelled', 'Page generation is unavailable');

      return context;
    });
  }

  /** Publishes a note-driven page; `owner` fences the write to a live workflow attempt. */
  publishPageTransform(input: TransformPublication, owner?: AgentRunOwner): PageVersionId {
    return this.database.transaction(pageChanges, (tx) => {
      if (owner) this.retirement.assertActive(tx, owner);

      const request = this.pages.transformInTransaction(tx, input);
      const context =
        request.resultVersionId === null
          ? this.context.readCapturedContext(tx, request.contextRequestId)
          : undefined;

      return this.pages.publishTransformInTransaction(tx, context, input);
    });
  }

  retryPageTransform(input: TransformRetry): TransformSnapshot {
    return this.database.transaction(pageChanges, (tx) => {
      const request = this.pages.transformInTransaction(tx, input);

      if (request.resultVersionId === null)
        this.context.readCapturedContext(tx, request.contextRequestId);

      return this.pages.retryTransformInTransaction(tx, input);
    });
  }

  applyPageProposal(input: ApplyProposalInput): ProposalOutcome {
    return this.database.transaction(pageChanges, (tx) => {
      const replay = this.pages.findProposalReceiptInTransaction(tx, {
        ...input,
        operation: 'apply'
      });

      if (replay) return replay;

      const request = this.activeProposalRequest(tx, input);
      let relevantValid = true;

      if (request) {
        const context = this.context.readCapturedContext(tx, request.contextRequestId);

        relevantValid =
          context.inputs.every((item) => this.context.inputIsCurrent(tx, item.input)) &&
          this.context.contextValidity(tx, request.contextRequestId);
      }

      return this.pages.applyProposalInTransaction(tx, input, relevantValid);
    });
  }

  keepPageProposal(input: KeepProposalInput): ProposalOutcome {
    return this.database.transaction(pageChanges, (tx) => {
      const replay = this.pages.findProposalReceiptInTransaction(tx, {
        ...input,
        operation: 'keep'
      });

      if (replay) return replay;

      const request = this.activeProposalRequest(tx, input);

      if (request) this.context.readCapturedContext(tx, request.contextRequestId);

      return this.pages.keepProposalInTransaction(tx, input);
    });
  }

  /** Captures the note's context for a field suggestion, announcing it once per intent. */
  requestTransformSuggestion(input: TransformSuggestionInput): TransformSuggestionRequested {
    return this.database.transaction(['notes'], (tx) => {
      const capture = {
        noteId: input.noteId,
        additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
        intentKey: `suggest/${input.field}/${input.intentKey}`,
        instruction: '',
        preferences: { language: input.language }
      };
      const existing = this.context.findIntent(tx, capture);
      const context = this.context.captureContext(tx, capture, crypto.randomUUID());
      const event: TransformSuggestionRequested = {
        type: 'TransformSuggestionRequested',
        eventId: `suggest/${context.requestId}`,
        causationId: null,
        correlationId: context.requestId,
        inputVersion: 1,
        depth: 0,
        noteId: input.noteId,
        contextRequestId: context.requestId,
        field: input.field,
        language: input.language
      };

      if (!existing) this.outbox.emit(tx, event);

      return event;
    });
  }

  /**
   * Suggests a title or instruction from the note's saved context. It never renames a note or
   * submits a transformation, and fails when the note's evidence changed while it ran.
   */
  async suggestTransformField(input: TransformSuggestionInput): Promise<string> {
    const event = this.requestTransformSuggestion(input);
    const context = this.context.noteContext({ requestId: event.contextRequestId });
    const id = triggeredExecutionId(event, { subscription: transformSuggestionSubscription, version: 1 });

    await this.control.start(TransformSuggestionWorkflow, { event: encodeEvent(event) }, { id });
    const suggestion = await this.control.result<string>(id);
    const current = this.context.captureNoteContext({
      noteId: input.noteId,
      additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
      instruction: '',
      preferences: { language: input.language },
      intentKey: crypto.randomUUID()
    });

    if (evidence(context) !== evidence(current))
      throw new StudyError('invalid_input', 'Suggestion context changed');

    return suggestion;
  }

  /** Pins the authored text of a whole notebook in a subject as study evidence. */
  captureStudyEvidence(input: CaptureStudyEvidenceInput): NoteStudyEvidence {
    return this.database.transaction(['notes'], (tx) => {
      const contextId = crypto.randomUUID();
      const note = requireNote(this.repository.find(tx, input.noteId));

      if (!note.projectIds.includes(input.projectId))
        throw new StudyError('invalid_input', 'Select a whole notebook in the requested subject');

      const snapshot = this.context.capture(tx, {
        noteId: input.noteId,
        requestId: contextId,
        intentKey: `study-evidence/${contextId}`,
        authoredOnly: true,
        instruction: '',
        preferences: { language: 'english' },
        inputs: []
      });

      if (!snapshot.messages.length)
        throw new StudyError('invalid_input', 'The notebook has no authored text');

      return { kind: 'note', contextId };
    });
  }

  /** The captured authored text of `input` as one document of paragraphs. */
  studyEvidenceInTransaction(
    tx: Transaction,
    input: NoteStudyEvidence,
    project?: ProjectId
  ): ResolvedContentInput {
    const { note, messages } = this.studyContext(tx, input, project);
    const blocks = messages.map((message) =>
      createBlock(
        { type: 'paragraph', inlines: [{ type: 'text', text: message.text, marks: [] }] },
        { type: 'authored' },
        blockIdSchema.parse(`note:${message.versionId}`)
      )
    );

    return {
      input,
      snapshotId: null,
      name: note.title,
      document: {
        blocks,
        meta: {
          extractor: null,
          extractorVersion: 1,
          provider: null,
          durationMs: null,
          pageCount: null,
          refiners: [],
          waitingFor: [],
          corrected: false,
          omissions: []
        }
      }
    };
  }

  private activeProposalRequest(
    tx: Transaction,
    input: ApplyProposalInput | KeepProposalInput
  ): TransformSnapshot | null {
    const request = this.pages.findTransformInTransaction(tx, input);

    if (request?.cancelled) throw new StudyError('cancelled', 'Proposal generation is unavailable');

    return request;
  }

  private studyContext(tx: Transaction, input: NoteStudyEvidence, project?: ProjectId) {
    const context = this.context.readCapturedContext(tx, input.contextId);
    const note = requireNote(this.repository.find(tx, context.noteId));

    if (
      context.intentKey !== `study-evidence/${input.contextId}` ||
      context.additionalNoteIds ||
      context.threadRoot !== undefined ||
      context.throughMessageId !== undefined ||
      (project !== undefined && !note.projectIds.includes(project))
    )
      throw new StudyError('invalid_input', 'Select a whole notebook in the requested subject');

    return {
      note,
      messages: context.messages.filter((message) => message.role === 'user' && message.text.trim())
    };
  }

  private studyNotesContextIn(
    tx: Transaction,
    request: TransformSnapshot,
    admitting = false
  ): PageTransformContext {
    const settings = request.studyNotes;

    if (!settings) throw new StudyError('invalid_input', 'Study notes request expected');

    const inputs: ContextInput[] = [];
    const messagesByVersion = new Map<ContextMessage['versionId'], ContextMessage>();

    for (const input of settings.inputs) {
      if (input.kind === 'note') {
        for (const message of this.studyContext(tx, input, settings.projectId).messages)
          messagesByVersion.set(message.versionId, message);
      } else inputs.push(this.fullDocument(tx, input, settings.projectId, admitting));
    }

    const messages = [...messagesByVersion.values()];

    if (inputs.length + messages.length > authoredPageInputLimit)
      throw new StudyError('not_enough', 'Select fewer sources for study notes');

    const size =
      messages.reduce((count, message) => count + message.text.length, 0) +
      inputs.reduce(
        (count, input) =>
          count + input.excerpts.reduce((total, excerpt) => total + excerpt.text.length, 0),
        0
      );

    if (size === 0 || size > studyEvidenceLimit)
      throw new StudyError('not_enough', 'Study evidence is empty or exceeds the generation limit');

    return {
      requestId: request.contextRequestId,
      noteId: null,
      intentKey: settings.key,
      instruction: request.instruction,
      preferences: { language: settings.language },
      selectionRevision: 0n,
      inputs,
      messages,
      excludedMessages: 0
    };
  }

  private fullDocument(
    tx: Transaction,
    input: DocumentInput,
    projectId: ProjectId,
    admitting: boolean
  ): ContextInput {
    const exact = this.exactDocument(tx, input, projectId, admitting);
    const excerpts = this.pages.wholeDocumentExcerpts(exact.document);

    if (!excerpts.length) throw new StudyError('invalid_input', 'Study evidence has no text');

    return {
      input,
      scope: { kind: 'document' },
      name: exact.name,
      pageId: exact.pageId,
      snapshotId: exact.snapshotId,
      document: exact.document,
      excerpts
    };
  }

  private exactDocument(
    tx: Transaction,
    input: DocumentInput,
    projectId: ProjectId,
    admitting: boolean
  ) {
    if (input.kind === 'source') {
      if (!this.sources.belongsToProjectInTransaction(tx, input.sourceId, projectId))
        throw new StudyError('invalid_input', 'Material is outside the requested subject');

      return { ...this.sources.extractionInTransaction(tx, input), pageId: null };
    }

    const version = this.pages.versionInTransaction(tx, input.versionId);
    const page = this.pages.pageInTransaction(tx, { id: version.pageId });

    if (
      version.status !== 'published' ||
      (admitting && (!page.projectIds.includes(projectId) || page.archivedAt !== null))
    )
      throw new StudyError('invalid_input', 'Select an active page in the requested subject');

    return { ...version, name: page.title };
  }
}
