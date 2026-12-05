import { Injectable } from '@nestjs/common';
import {
  noteContextIntentSchema,
  resolvedSelectionSchema,
  runSelectionContextSchema,
  selectionReferenceKey,
  StudyError,
  validBlockTextRange
} from '@study/contracts';
import type {
  CaptureNoteContext,
  MessageId,
  NoteContextIntent,
  NoteId,
  NoteMessageSnapshot,
  NoteSelectionTarget,
  PartId,
  ReplySnapshotInput,
  ResolvedSelection,
  RunSelectionContext,
  SelectionReference
} from '@study/contracts';

import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { parseStored, stringify } from '../core/workflows/schema-json.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { historyLimit, NoteContextRepository } from './note-context.repository.ts';
import type { HistoryPolicy } from './note-context.repository.ts';
import { generationRetired } from './notes.repository.ts';
import { noteDeleting, readNotebookBody } from './notes.repository.ts';

export interface CaptureInput extends NoteContextIntent {
  requestId: string;
  authoredOnly?: boolean;
  inputs: ResolvedSelection[];
}

export interface ActiveScope {
  throughMessageId?: MessageId;
  threadRoot?: PartId;
  deferPendingAttachments?: boolean;
}

/** Comparable form of an intent; Ask digests replace their message boundary. */
function canonicalIntent(input: NoteContextIntent) {
  return stringify({
    noteId: input.noteId,
    additionalNoteIds: input.additionalNoteIds,
    threadRoot: input.threadRoot,
    throughMessageId: input.askDigest ? undefined : input.throughMessageId,
    askDigest: input.askDigest,
    intentKey: input.intentKey,
    instruction: input.instruction,
    preferences: { language: input.preferences.language, detail: input.preferences.detail }
  });
}

function canonicalTarget(target: ResolvedSelection): string {
  return stringify(resolvedSelectionSchema.parse(target));
}

/** Captures, replays and validates the exact note context a generation request reads. */
@Injectable()
export class NoteContextService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteContextRepository,
    private readonly pages: PagesService,
    private readonly sources: SourcesService
  ) {}

  captureNoteContext(input: CaptureNoteContext): RunSelectionContext {
    return this.database.transaction(['notes'], (tx) =>
      this.captureContext(tx, input, crypto.randomUUID())
    );
  }

  /** Retained context, readable after its inputs retire. */
  inspectNoteContext({ requestId }: ReplySnapshotInput): RunSelectionContext {
    return this.database.read((tx) => this.requiredContext(tx, requestId, false));
  }

  noteContext({ requestId }: ReplySnapshotInput): RunSelectionContext {
    return this.database.read((tx) => {
      const snapshot = this.requiredContext(tx, requestId, true);

      for (const target of snapshot.inputs) this.assertCapturedTarget(tx, target);

      return snapshot;
    });
  }

  /** Replays the context captured for an intent, or captures the note's active material once. */
  captureContext(
    tx: Transaction,
    input: NoteContextIntent,
    requestId: string,
    deferPendingAttachments = false
  ): RunSelectionContext {
    const existing = this.findIntent(tx, input);

    if (existing) {
      for (const target of existing.inputs) this.assertCapturedTarget(tx, target);

      return existing;
    }

    const ids = [input.noteId, ...(input.additionalNoteIds ?? [])];

    if (
      new Set(ids).size !== ids.length ||
      (ids.length > 1 && (input.threadRoot !== undefined || input.throughMessageId !== undefined))
    )
      throw new StudyError('invalid_input', 'Combined capture requires distinct whole notes');

    const targets = ids.flatMap((noteId) =>
      this.activeNoteTargets(tx, noteId, { ...input, deferPendingAttachments })
    );
    const inputs = input.additionalNoteIds
      ? this.resolveCombinedTargets(tx, targets)
      : this.resolveTargets(tx, targets);

    return this.capture(tx, { ...input, requestId, inputs });
  }

  /** Persists the history and resolved inputs a request reads, pinning every exact input. */
  capture(tx: Transaction, input: CaptureInput): RunSelectionContext {
    const row = this.repository.note(tx, input.noteId);
    const captured = this.captureHistory(tx, input);
    let history = input.authoredOnly ? captured.filter((item) => item.text.trim()) : captured;

    const includedNotes = input.additionalNoteIds?.map((noteId) => {
      const included = this.repository.note(tx, noteId);

      history = [...history, ...this.repository.history(tx, noteId, undefined, undefined, true)];

      return { noteId, title: included.title, selectionRevision: included.selection_revision };
    });

    if (history.reduce((size, item) => size + item.text.length, 0) > historyLimit)
      throw new StudyError('not_enough', 'Combined note context exceeds limit');

    if (!history.length && !input.inputs.length)
      throw new StudyError('invalid_input', 'Context has no selected input or note');

    const intent: NoteContextIntent = {
      additionalNoteIds: input.additionalNoteIds,
      noteId: input.noteId,
      intentKey: input.intentKey,
      instruction: input.instruction,
      preferences: input.preferences,
      threadRoot: input.threadRoot,
      throughMessageId: input.throughMessageId,
      askDigest: input.askDigest
    };
    const total = [input.noteId, ...(input.additionalNoteIds ?? [])].reduce(
      (count, id) => count + this.repository.messageCount(tx, id),
      0
    );
    const snapshot: RunSelectionContext = {
      ...intent,
      requestId: input.requestId,
      selectionRevision: row.selection_revision,
      inputs: input.inputs,
      messages: history,
      includedNotes,
      excludedMessages: total - history.length
    };

    this.repository.insert(tx, {
      requestId: input.requestId,
      noteId: row.id,
      intentKey: input.intentKey,
      intent: stringify(noteContextIntentSchema.parse(intent)),
      snapshot: stringify(runSelectionContextSchema.parse(snapshot))
    });

    for (const { input: reference } of input.inputs) {
      if (reference.kind === 'page')
        this.repository.pinPage(tx, input.requestId, reference.versionId);
      else this.repository.pinSource(tx, input.requestId, reference);
    }

    return snapshot;
  }

  /** The context already captured for this intent key; a different intent under the key is rejected. */
  findIntent(tx: Transaction, input: NoteContextIntent): RunSelectionContext | null {
    if (this.repository.intentRetired(tx, input.noteId, input.intentKey))
      throw new StudyError('not_found', 'Captured input history is unavailable');

    const row = this.repository.byIntent(tx, input.noteId, input.intentKey);

    if (!row) return null;

    this.assertAvailable(tx, row.request_id, true);

    if (
      canonicalIntent(parseStored(noteContextIntentSchema, row.intent)) !== canonicalIntent(input)
    )
      throw new StudyError('invalid_input', 'Intent key already captures different work');

    return this.decodeContext(tx, row.snapshot);
  }

  /** Captured context whose note and exact inputs remain available. */
  readCapturedContext(tx: Transaction, requestId: string): RunSelectionContext {
    const snapshot = this.requiredContext(tx, requestId, true);

    this.repository.note(tx, snapshot.noteId);

    for (const target of snapshot.inputs) this.assertCapturedTarget(tx, target);

    return snapshot;
  }

  findContext(tx: Transaction, requestId: string): RunSelectionContext | null {
    this.assertAvailable(tx, requestId, true);

    const row = this.repository.byRequest(tx, requestId);

    return row ? this.decodeContext(tx, row.snapshot) : null;
  }

  requiredContext(tx: Transaction, requestId: string, available: boolean): RunSelectionContext {
    this.assertAvailable(tx, requestId, available);

    const row = this.repository.byRequest(tx, requestId);

    if (!row) throw new StudyError('not_found', 'Captured context is unavailable');

    return available
      ? this.decodeContext(tx, row.snapshot)
      : parseStored(runSelectionContextSchema, row.snapshot);
  }

  /** Whether the note selections and messages a context read are still the selected ones. */
  contextValidity(tx: Transaction, requestId: string): boolean {
    const captured = this.requiredContext(tx, requestId, true);

    return (
      this.repository.note(tx, captured.noteId).selection_revision === captured.selectionRevision &&
      (captured.includedNotes ?? []).every(
        (item) =>
          this.repository.note(tx, item.noteId).selection_revision === item.selectionRevision
      ) &&
      captured.messages.every(
        (item) => this.repository.activeVersion(tx, item.messageId) === item.versionId
      )
    );
  }

  assertCapturedTarget(tx: Transaction, target: ResolvedSelection): void {
    const resolved = this.resolveSelection(tx, target);

    if (canonicalTarget({ ...resolved, name: target.name }) !== canonicalTarget(target))
      throw new StudyError('not_found', 'Captured exact content is unavailable');
  }

  /** Whether an exact input is still its owner's current content. */
  inputIsCurrent(tx: Transaction, input: SelectionReference): boolean {
    if (input.kind === 'page') {
      const version = this.pages.versionInTransaction(tx, input.versionId);

      return this.pages.pageInTransaction(tx, { id: version.pageId }).headVersionId === version.id;
    }

    const current = this.sources.currentExtractionInTransaction(tx, input.sourceId);

    return (
      current !== null &&
      current.revision === input.revision &&
      current.snapshotId === input.snapshotId
    );
  }

  resolveTargets(tx: Transaction, targets: readonly NoteSelectionTarget[]): ResolvedSelection[] {
    if (
      new Set(targets.map((target) => selectionReferenceKey(target.input))).size !== targets.length
    )
      throw new StudyError('invalid_input', 'Duplicate selected version');

    const resolved = targets.map((target) => this.resolveSelection(tx, target));

    if (resolved.reduce((sum, item) => sum + item.excerpts.length, 0) > 200)
      throw new StudyError('not_enough', 'Active note context has too many passages');

    if (
      resolved.reduce(
        (sum, item) => sum + item.excerpts.reduce((n, excerpt) => n + excerpt.text.length, 0),
        0
      ) > 100000
    )
      throw new StudyError('not_enough', 'Active note context exceeds limit');

    return resolved;
  }

  /** Exact public content of a selection target. */
  resolveSelection(tx: Transaction, target: NoteSelectionTarget): ResolvedSelection {
    const content = this.exactContent(tx, target);
    const { document } = content;
    const scope = target.scope;
    const spans =
      scope.kind === 'ranges'
        ? scope.ranges
        : document.blocks.flatMap((block) =>
            (scope.kind === 'document' && block.text.length > 0) ||
            (scope.kind === 'blocks' && scope.blockIds.includes(block.id))
              ? [{ blockId: block.id, start: 0, end: block.text.length }]
              : []
          );

    if (
      scope.kind === 'blocks' &&
      (new Set(scope.blockIds).size !== scope.blockIds.length ||
        spans.length !== scope.blockIds.length)
    )
      throw new StudyError('invalid_input', 'Invalid selected blocks');

    const seen = new Set<string>();
    const excerpts = spans.map((range) => {
      const key = `${range.blockId}:${range.start}:${range.end}`;

      if (!validBlockTextRange(document, range) || range.start === range.end || seen.has(key))
        throw new StudyError('invalid_input', 'Invalid selected range');

      seen.add(key);
      const blockOrdinal = document.blocks.findIndex((block) => block.id === range.blockId);
      const block = document.blocks[blockOrdinal]!;

      return {
        ...range,
        blockOrdinal,
        text: block.text.slice(range.start, range.end),
        anchor: block.anchor,
        content: scope.kind === 'ranges' ? undefined : block.content
      };
    });

    if (!excerpts.length || !excerpts.some((item) => item.text.trim()))
      throw new StudyError('invalid_input', 'Selected content has no text');

    return {
      ...target,
      snapshotId: content.snapshotId,
      pageId: content.pageId,
      name: content.name,
      document: scope.kind === 'document' ? document : undefined,
      excerpts
    };
  }

  /** Every active note membership supplies its current complete body. */
  activeNoteTargets(
    tx: Transaction,
    noteId: NoteId,
    scope: ActiveScope = {}
  ): NoteSelectionTarget[] {
    const ids = this.repository.membership(tx, noteId, scope);
    const targets: NoteSelectionTarget[] = [];

    for (const id of ids.pages) {
      const version = this.pages.pageInTransaction(tx, { id }).version;

      if (
        version?.status === 'published' &&
        version.document.blocks.some((block) => block.text.trim())
      )
        targets.push({
          input: { kind: 'page', versionId: version.id },
          scope: { kind: 'document' }
        });
    }

    for (const id of ids.sources) {
      const extraction = this.sources.currentExtractionInTransaction(tx, id);

      if (!extraction) {
        if (scope.deferPendingAttachments && ids.deferredSourceIds.includes(id)) continue;

        throw new StudyError('not_enough', 'A note source is still being processed');
      }

      if (extraction.document.blocks.some((block) => block.text.trim()))
        targets.push({
          input: {
            kind: 'source',
            sourceId: id,
            revision: extraction.revision,
            snapshotId: extraction.snapshotId
          },
          scope: { kind: 'document' }
        });
    }

    return targets;
  }

  /** Complete selected message versions of a note scope, oldest first. */
  noteHistory(
    tx: Transaction,
    noteId: NoteId,
    through?: MessageId,
    threadRoot?: PartId,
    allowEmpty = false,
    policy: HistoryPolicy = {}
  ): NoteMessageSnapshot[] {
    return this.repository.history(tx, noteId, through, threadRoot, allowEmpty, policy);
  }

  notebookBody(tx: Transaction, noteId: NoteId): NoteMessageSnapshot | undefined {
    return readNotebookBody(tx, noteId);
  }

  /** Complete title context while an assistant reply may still be generating. */
  titleHistory(tx: Transaction, noteId: NoteId): NoteMessageSnapshot[] {
    const body = readNotebookBody(tx, noteId);

    if (body) return body.text.length <= historyLimit ? [body] : [];

    const merged = this.repository.isMerged(tx, noteId);

    return this.repository.history(tx, noteId, undefined, undefined, merged, {
      pendingAssistant: 'omit',
      bounded: merged
    });
  }

  private captureHistory(tx: Transaction, input: CaptureInput): NoteMessageSnapshot[] {
    if (input.authoredOnly) {
      const body = readNotebookBody(tx, input.noteId);

      if (body) return [body];
    }

    let history = this.repository.history(
      tx,
      input.noteId,
      input.throughMessageId,
      input.threadRoot,
      true,
      {
        authoredOnly: input.authoredOnly,
        pendingAssistant: input.throughMessageId !== undefined ? 'omit' : undefined
      }
    );

    if (input.threadRoot !== undefined) {
      const messageId = this.repository.threadRootMessage(tx, input.threadRoot);

      if (messageId === null) throw new StudyError('not_found', 'Thread root is unavailable');

      const root = this.repository.root(tx, input.noteId, messageId);
      const size = root.text.length + history.reduce((n, item) => n + item.text.length, 0);

      if (size > historyLimit) throw new StudyError('not_enough', 'Thread context exceeds limit');

      history = [root, ...history];
    }

    if (
      input.throughMessageId !== undefined &&
      history.at(-1)?.messageId !== input.throughMessageId
    )
      throw new StudyError('invalid_input', 'Note boundary is unavailable in this scope');

    return history;
  }

  /** Union exact selected passages without duplicating shared source versions. */
  private resolveCombinedTargets(
    tx: Transaction,
    targets: readonly NoteSelectionTarget[]
  ): ResolvedSelection[] {
    const grouped = new Map<string, ResolvedSelection[]>();

    for (const target of targets) {
      const key = selectionReferenceKey(target.input);

      grouped.set(key, [...(grouped.get(key) ?? []), this.resolveSelection(tx, target)]);
    }

    return this.resolveTargets(
      tx,
      [...grouped.values()].map((items): NoteSelectionTarget => {
        const whole = items.find((item) => item.scope.kind === 'document');

        if (whole) return whole;

        const first = items[0]!;

        if (items.length === 1) return first;

        if (items.every((item) => item.scope.kind === 'blocks')) {
          const blockIds = [
            ...new Set(
              items.flatMap((item) => (item.scope.kind === 'blocks' ? item.scope.blockIds : []))
            )
          ];

          return { input: first.input, scope: { kind: 'blocks', blockIds } };
        }

        const ranges = [
          ...new Map(
            items
              .flatMap((item) =>
                item.excerpts.map(({ blockId, start, end }) => ({ blockId, start, end }))
              )
              .map((range) => [`${range.blockId}:${range.start}:${range.end}`, range])
          ).values()
        ];

        return { input: first.input, scope: { kind: 'ranges', ranges } };
      })
    );
  }

  private exactContent(tx: Transaction, target: NoteSelectionTarget) {
    const input = target.input;

    if (input.kind === 'source')
      return { ...this.sources.extractionInTransaction(tx, input), pageId: null };

    const version = this.pages.versionInTransaction(tx, input.versionId);

    if (version.status !== 'published')
      throw new StudyError('invalid_input', 'Selected authored version is unpublished');

    const page = this.pages.pageInTransaction(tx, { id: version.pageId });

    return { ...version, pageId: page.id, name: page.title };
  }

  /** Retired intents and retired generation correlations make a capture unavailable. */
  private assertAvailable(tx: Transaction, requestId: string, actionable: boolean): void {
    if (this.repository.requestRetired(tx, requestId))
      throw new StudyError('not_found', 'Captured input history is unavailable');

    if (actionable && generationRetired(tx, requestId))
      throw new StudyError('not_found', 'Captured reply has been retired');
  }

  private decodeContext(tx: Transaction, value: string): RunSelectionContext {
    const snapshot = parseStored(runSelectionContextSchema, value);

    for (const id of [snapshot.noteId, ...(snapshot.additionalNoteIds ?? [])])
      if (noteDeleting(tx, id)) throw new StudyError('not_found', 'Captured note is unavailable');

    for (const item of snapshot.messages)
      if (!this.repository.versionMatches(tx, item))
        throw new StudyError('not_found', 'Captured note version is unavailable');

    return snapshot;
  }
}
