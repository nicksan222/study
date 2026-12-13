/** Note-side coordination of page generation, page proposals and notebook study evidence. */
import { Injectable } from '@nestjs/common';
import { authoredPageInputLimit, blockIdSchema, createBlock } from '@study/server/api';
import type {
  ApplyProposalInput,
  KeepProposalInput,
  PageTransformContext,
  ProposalOutcome,
  StudyNotesRequest,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot
} from '@study/server/api';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { everyAsync } from '#core/database/sequence.service';
import { OutboxDispatcher, triggeredExecutionId } from '#core/outbox/outbox-dispatcher.service';
import { OutboxService } from '#core/outbox/outbox.service';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { NoteId, PageVersionId, ProjectId } from '../../api/ids.ts';
import type { ResolvedContentInput } from '../../api/inputs.ts';
import { PagesService } from '../../pages/pages.service.ts';
import type { NotePageWork, TransformRetry } from '../../pages/pages.service.types.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import type { CaptureStudyEvidenceInput } from '../dto/note-inputs.dto.ts';
import type { TransformSuggestionInput } from '../dto/suggest-transform-field.dto.ts';
import type { RunSelectionContext } from '../entities/note-context.entity.ts';
import type { Note } from '../entities/note.entity.ts';
import * as featureErrors from '../errors.ts';
import { NotesRepository, requireNote } from '../notes.repository.ts';
import { NoteContextService } from './note-context.service.ts';
import type {
  ContextInput,
  ContextMessage,
  DocumentInput,
  NoteStudyEvidence,
  TransformSuggestionRequested
} from './note-pages.types.ts';
import { transformSuggestionSubscription } from './workflows/transform-suggestion.workflow.ts';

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
export class NotePagesService implements NotePageWork {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly pages: PagesService,
    private readonly sources: SourcesService,
    private readonly context: NoteContextService,
    private readonly control: WorkflowControlService,
    private readonly dispatcher: OutboxDispatcher
  ) {}

  notebookNote(id: NoteId): Promise<Note> {
    return this.database.read((tx) => this.repository.requireNotebook(tx, id));
  }

  async generateStudyNotes(input: StudyNotesRequest): Promise<TransformSnapshot> {
    return this.database.transaction(pageChanges, async (tx) => {
      const { created, request } = await this.pages.requestStudyNotesInTransaction(tx, input);

      if (created) await this.studyNotesContextIn(tx, request, true);

      return request;
    });
  }

  async studyNotesContext(input: TransformKey): Promise<PageTransformContext> {
    return this.database.read(async (tx) =>
      this.studyNotesContextIn(tx, await this.pages.transformInTransaction(tx, input))
    );
  }

  /** Publishes generated study notes; `owner` fences the write to a live workflow attempt. */
  async publishStudyNotes(
    input: TransformPublication,
    owner?: AgentRunOwner
  ): Promise<PageVersionId> {
    return this.publishTransform(input, owner, (tx, request) =>
      this.studyNotesContextIn(tx, request)
    );
  }

  async requestPageTransform(input: TransformRequest): Promise<TransformSnapshot> {
    return this.database.transaction(pageChanges, async (tx) =>
      this.pages.requestTransformInTransaction(
        tx,
        await this.context.readCapturedContext(tx, input.contextRequestId),
        input
      )
    );
  }

  async pageTransformContext(input: TransformKey): Promise<PageTransformContext> {
    return this.database.read(async (tx) => {
      const request = await this.pages.transformInTransaction(tx, input);
      const context = await this.context.readCapturedContext(tx, request.contextRequestId);

      if (request.cancelled || context.instruction !== request.instruction)
        throw featureErrors.cancelled('Page generation is unavailable');

      return context;
    });
  }

  /** Publishes a note-driven page; `owner` fences the write to a live workflow attempt. */
  async publishPageTransform(
    input: TransformPublication,
    owner?: AgentRunOwner
  ): Promise<PageVersionId> {
    return this.publishTransform(input, owner, (tx, request) =>
      this.context.readCapturedContext(tx, request.contextRequestId)
    );
  }

  private async publishTransform(
    input: TransformPublication,
    owner: AgentRunOwner | undefined,
    readContext: (tx: Transaction, request: TransformSnapshot) => Promise<PageTransformContext>
  ) {
    return this.database.transaction(pageChanges, async (tx) => {
      if (owner) await this.retirement.assertActive(tx, owner);

      const request = await this.pages.transformInTransaction(tx, input);
      const context = request.resultVersionId === null ? await readContext(tx, request) : undefined;

      return this.pages.publishTransformInTransaction(tx, context, input);
    });
  }

  async retryPageTransform(input: TransformRetry): Promise<TransformSnapshot> {
    return this.database.transaction(pageChanges, async (tx) => {
      const request = await this.pages.transformInTransaction(tx, input);

      if (request.resultVersionId === null)
        await this.context.readCapturedContext(tx, request.contextRequestId);

      return this.pages.retryTransformInTransaction(tx, input);
    });
  }

  async applyPageProposal(input: ApplyProposalInput): Promise<ProposalOutcome> {
    return this.database.transaction(pageChanges, async (tx) => {
      const replay = await this.pages.findProposalReceiptInTransaction(tx, {
        ...input,
        operation: 'apply'
      });

      if (replay) return replay;

      const request = await this.activeProposalRequest(tx, input);
      let relevantValid = true;

      if (request) {
        const context = await this.context.readCapturedContext(tx, request.contextRequestId);

        relevantValid =
          (await everyAsync(context.inputs, async (item) =>
            this.context.inputIsCurrent(tx, item.input)
          )) && (await this.context.contextValidity(tx, request.contextRequestId));
      }

      return this.pages.applyProposalInTransaction(tx, input, relevantValid);
    });
  }

  async keepPageProposal(input: KeepProposalInput): Promise<ProposalOutcome> {
    return this.database.transaction(pageChanges, async (tx) => {
      const replay = await this.pages.findProposalReceiptInTransaction(tx, {
        ...input,
        operation: 'keep'
      });

      if (replay) return replay;

      const request = await this.activeProposalRequest(tx, input);

      if (request) await this.context.readCapturedContext(tx, request.contextRequestId);

      return this.pages.keepProposalInTransaction(tx, input);
    });
  }

  /** Captures the note's context for a field suggestion, announcing it once per intent. */
  async requestTransformSuggestion(
    input: TransformSuggestionInput
  ): Promise<TransformSuggestionRequested> {
    return this.database.transaction(['notes'], async (tx) => {
      const capture = {
        noteId: input.noteId,
        additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
        intentKey: `suggest/${input.field}/${input.intentKey}`,
        instruction: '',
        preferences: { language: input.language }
      };
      const existing = await this.context.findIntent(tx, capture);
      const context = await this.context.captureContext(tx, capture, crypto.randomUUID());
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

      if (!existing) await this.outbox.emit(tx, event);

      return event;
    });
  }

  /**
   * Suggests a title or instruction from the note's saved context. It never renames a note or
   * submits a transformation, and fails when the note's evidence changed while it ran.
   */
  async suggestTransformField(input: TransformSuggestionInput): Promise<string> {
    const event = await this.requestTransformSuggestion(input);
    const context = await this.context.noteContext({ requestId: event.contextRequestId });
    const id = triggeredExecutionId(event, transformSuggestionSubscription);

    await this.dispatcher.dispatch();
    const suggestion = await this.control.result<string>(id);
    const current = await this.context.captureNoteContext({
      noteId: input.noteId,
      additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
      instruction: '',
      preferences: { language: input.language },
      intentKey: crypto.randomUUID()
    });

    if (evidence(context) !== evidence(current))
      throw featureErrors.invalidInput('Suggestion context changed');

    return suggestion;
  }

  /** Pins the authored text of a whole notebook in a subject as study evidence. */
  async captureStudyEvidence(input: CaptureStudyEvidenceInput): Promise<NoteStudyEvidence> {
    return this.database.transaction(['notes'], async (tx) => {
      const contextId = crypto.randomUUID();
      const note = requireNote(await this.repository.find(tx, input.noteId));

      if (!note.projectIds.includes(input.projectId))
        throw featureErrors.invalidInput('Select a whole notebook in the requested subject');

      const snapshot = await this.context.capture(tx, {
        noteId: input.noteId,
        requestId: contextId,
        intentKey: `study-evidence/${contextId}`,
        authoredOnly: true,
        instruction: '',
        preferences: { language: 'english' },
        inputs: []
      });

      if (!snapshot.messages.length)
        throw featureErrors.invalidInput('The notebook has no authored text');

      return { kind: 'note', contextId };
    });
  }

  /** The captured authored text of `input` as one document of paragraphs. */
  async studyEvidenceInTransaction(
    tx: Transaction,
    input: NoteStudyEvidence,
    project?: ProjectId
  ): Promise<ResolvedContentInput> {
    const { note, messages } = await this.studyContext(tx, input, project);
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

  private async activeProposalRequest(
    tx: Transaction,
    input: ApplyProposalInput | KeepProposalInput
  ): Promise<TransformSnapshot | null> {
    const request = await this.pages.findTransformInTransaction(tx, input);

    if (request?.cancelled) throw featureErrors.cancelled('Proposal generation is unavailable');

    return request;
  }

  private async studyContext(tx: Transaction, input: NoteStudyEvidence, project?: ProjectId) {
    const context = await this.context.readCapturedContext(tx, input.contextId);
    const note = requireNote(await this.repository.find(tx, context.noteId));

    if (
      context.intentKey !== `study-evidence/${input.contextId}` ||
      context.additionalNoteIds ||
      context.threadRoot !== undefined ||
      context.throughMessageId !== undefined ||
      (project !== undefined && !note.projectIds.includes(project))
    )
      throw featureErrors.invalidInput('Select a whole notebook in the requested subject');

    return {
      note,
      messages: context.messages.filter((message) => message.role === 'user' && message.text.trim())
    };
  }

  private async studyNotesContextIn(
    tx: Transaction,
    request: TransformSnapshot,
    admitting = false
  ): Promise<PageTransformContext> {
    const settings = request.studyNotes;

    if (!settings) throw featureErrors.invalidInput('Study notes request expected');

    const inputs: ContextInput[] = [];
    const messagesByVersion = new Map<ContextMessage['versionId'], ContextMessage>();

    for (const input of settings.inputs) {
      if (input.kind === 'note') {
        for (const message of (await this.studyContext(tx, input, settings.projectId)).messages)
          messagesByVersion.set(message.versionId, message);
      } else inputs.push(await this.fullDocument(tx, input, settings.projectId, admitting));
    }

    const messages = [...messagesByVersion.values()];

    if (inputs.length + messages.length > authoredPageInputLimit)
      throw featureErrors.notEnough('Select fewer sources for study notes');

    const size =
      messages.reduce((count, message) => count + message.text.length, 0) +
      inputs.reduce(
        (count, input) =>
          count + input.excerpts.reduce((total, excerpt) => total + excerpt.text.length, 0),
        0
      );

    if (size === 0 || size > studyEvidenceLimit)
      throw featureErrors.notEnough('Study evidence is empty or exceeds the generation limit');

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

  private async fullDocument(
    tx: Transaction,
    input: DocumentInput,
    projectId: ProjectId,
    admitting: boolean
  ): Promise<ContextInput> {
    const exact = await this.exactDocument(tx, input, projectId, admitting);
    const excerpts = this.pages.wholeDocumentExcerpts(exact.document);

    if (!excerpts.length) throw featureErrors.invalidInput('Study evidence has no text');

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

  private async exactDocument(
    tx: Transaction,
    input: DocumentInput,
    projectId: ProjectId,
    admitting: boolean
  ) {
    if (input.kind === 'source') {
      if (!(await this.sources.belongsToProjectInTransaction(tx, input.sourceId, projectId)))
        throw featureErrors.invalidInput('Material is outside the requested subject');

      return { ...(await this.sources.extractionInTransaction(tx, input)), pageId: null };
    }

    const version = await this.pages.versionInTransaction(tx, input.versionId);
    const page = await this.pages.pageInTransaction(tx, { id: version.pageId });

    if (
      version.status !== 'published' ||
      (admitting && (!page.projectIds.includes(projectId) || page.archivedAt !== null))
    )
      throw featureErrors.invalidInput('Select an active page in the requested subject');

    return { ...version, name: page.title };
  }
}
