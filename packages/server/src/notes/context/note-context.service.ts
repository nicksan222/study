import { Injectable } from '@nestjs/common';
import { validBlockTextRange } from '@study/server/api';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { everyAsync } from '#core/database/sequence.service';
import { parseStored, stringify } from '#core/workflows/schema-json.service';

import type { MessageId, NoteId, PartId } from '../../api/ids.ts';
import { PagesService } from '../../pages/pages.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import type { CaptureNoteContext } from '../dto/note-selection.dto.ts';
import type { ReplySnapshotInput } from '../dto/reply-inputs.dto.ts';
import {
  noteContextIntentSchema,
  resolvedSelectionSchema,
  runSelectionContextSchema
} from '../entities/note-context.entity.ts';
import type {
  NoteContextIntent,
  NoteMessageSnapshot,
  NoteSelectionTarget,
  ResolvedSelection,
  RunSelectionContext,
  SelectionReference
} from '../entities/note-context.entity.ts';
import * as featureErrors from '../errors.ts';
import { generationRetired } from '../notes.repository.ts';
import { noteDeleting, readNotebookBody } from '../notes.repository.ts';
import { selectionReferenceKey } from '../support/selection-reference-key.shared.ts';
import { historyLimit, NoteContextRepository } from './note-context.repository.ts';
import type { ActiveScope, CaptureInput, HistoryPolicy } from './note-context.types.ts';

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

  captureNoteContext(input: CaptureNoteContext): Promise<RunSelectionContext> {
    return this.database.transaction(['notes'], (tx) =>
      this.captureContext(tx, input, crypto.randomUUID())
    );
  }

  /** Retained context, readable after its inputs retire. */
  inspectNoteContext({ requestId }: ReplySnapshotInput): Promise<RunSelectionContext> {
    return this.database.read((tx) => this.requiredContext(tx, requestId, false));
  }

  async noteContext({ requestId }: ReplySnapshotInput): Promise<RunSelectionContext> {
    return this.database.read(async (tx) => {
      const snapshot = await this.requiredContext(tx, requestId, true);

      for (const target of snapshot.inputs) await this.assertCapturedTarget(tx, target);

      return snapshot;
    });
  }

  /** Replays the context captured for an intent, or captures the note's active material once. */
  async captureContext(
    tx: Transaction,
    input: NoteContextIntent,
    requestId: string,
    deferPendingAttachments = false
  ): Promise<RunSelectionContext> {
    const existing = await this.findIntent(tx, input);

    if (existing) {
      for (const target of existing.inputs) await this.assertCapturedTarget(tx, target);

      return existing;
    }

    const ids = [input.noteId, ...(input.additionalNoteIds ?? [])];

    if (
      new Set(ids).size !== ids.length ||
      (ids.length > 1 && (input.threadRoot !== undefined || input.throughMessageId !== undefined))
    )
      throw featureErrors.invalidInput('Combined capture requires distinct whole notes');

    const targets = (
      await Array.fromAsync(ids, async (noteId) =>
        this.activeNoteTargets(tx, noteId, { ...input, deferPendingAttachments })
      )
    ).flat();
    const inputs = input.additionalNoteIds
      ? await this.resolveCombinedTargets(tx, targets)
      : await this.resolveTargets(tx, targets);

    return this.capture(tx, { ...input, requestId, inputs });
  }

  /** Persists the history and resolved inputs a request reads, pinning every exact input. */
  async capture(tx: Transaction, input: CaptureInput): Promise<RunSelectionContext> {
    const row = await this.repository.note(tx, input.noteId);
    const captured = await this.captureHistory(tx, input);
    let history = input.authoredOnly ? captured.filter((item) => item.text.trim()) : captured;

    const includedNotes =
      input.additionalNoteIds &&
      (await Array.fromAsync(input.additionalNoteIds, async (noteId) => {
        const included = await this.repository.note(tx, noteId);

        history = [
          ...history,
          ...(await this.repository.history(tx, noteId, undefined, undefined, true))
        ];

        return { noteId, title: included.title, selectionRevision: included.selection_revision };
      }));

    if (history.reduce((size, item) => size + item.text.length, 0) > historyLimit)
      throw featureErrors.notEnough('Combined note context exceeds limit');

    if (!history.length && !input.inputs.length)
      throw featureErrors.invalidInput('Context has no selected input or note');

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
    let total = 0;

    for (const id of [input.noteId, ...(input.additionalNoteIds ?? [])])
      total += await this.repository.messageCount(tx, id);

    const snapshot: RunSelectionContext = {
      ...intent,
      requestId: input.requestId,
      selectionRevision: row.selection_revision,
      inputs: input.inputs,
      messages: history,
      includedNotes,
      excludedMessages: total - history.length
    };

    await this.repository.insert(tx, {
      requestId: input.requestId,
      noteId: row.id,
      intentKey: input.intentKey,
      intent: stringify(noteContextIntentSchema.parse(intent)),
      snapshot: stringify(runSelectionContextSchema.parse(snapshot))
    });

    for (const { input: reference } of input.inputs) {
      if (reference.kind === 'page')
        await this.repository.pinPage(tx, input.requestId, reference.versionId);
      else await this.repository.pinSource(tx, input.requestId, reference);
    }

    return snapshot;
  }

  /** The context already captured for this intent key; a different intent under the key is rejected. */
  async findIntent(tx: Transaction, input: NoteContextIntent): Promise<RunSelectionContext | null> {
    if (await this.repository.intentRetired(tx, input.noteId, input.intentKey))
      throw featureErrors.notFound('Captured input history is unavailable');

    const row = await this.repository.byIntent(tx, input.noteId, input.intentKey);

    if (!row) return null;

    await this.assertAvailable(tx, row.request_id, true);

    if (
      canonicalIntent(parseStored(noteContextIntentSchema, row.intent)) !== canonicalIntent(input)
    )
      throw featureErrors.invalidInput('Intent key already captures different work');

    return this.decodeContext(tx, row.snapshot);
  }

  /** Captured context whose note and exact inputs remain available. */
  async readCapturedContext(tx: Transaction, requestId: string): Promise<RunSelectionContext> {
    const snapshot = await this.requiredContext(tx, requestId, true);

    await this.repository.note(tx, snapshot.noteId);

    for (const target of snapshot.inputs) await this.assertCapturedTarget(tx, target);

    return snapshot;
  }

  async findContext(tx: Transaction, requestId: string): Promise<RunSelectionContext | null> {
    await this.assertAvailable(tx, requestId, true);

    const row = await this.repository.byRequest(tx, requestId);

    return row ? await this.decodeContext(tx, row.snapshot) : null;
  }

  async requiredContext(
    tx: Transaction,
    requestId: string,
    available: boolean
  ): Promise<RunSelectionContext> {
    await this.assertAvailable(tx, requestId, available);

    const row = await this.repository.byRequest(tx, requestId);

    if (!row) throw featureErrors.notFound('Captured context is unavailable');

    return available
      ? await this.decodeContext(tx, row.snapshot)
      : parseStored(runSelectionContextSchema, row.snapshot);
  }

  /** Whether the note selections and messages a context read are still the selected ones. */
  async contextValidity(tx: Transaction, requestId: string): Promise<boolean> {
    const captured = await this.requiredContext(tx, requestId, true);

    return (
      (await this.repository.note(tx, captured.noteId)).selection_revision ===
        captured.selectionRevision &&
      (await everyAsync(
        captured.includedNotes ?? [],
        async (item) =>
          (await this.repository.note(tx, item.noteId)).selection_revision ===
          item.selectionRevision
      )) &&
      (await everyAsync(
        captured.messages,
        async (item) => (await this.repository.activeVersion(tx, item.messageId)) === item.versionId
      ))
    );
  }

  async assertCapturedTarget(tx: Transaction, target: ResolvedSelection): Promise<void> {
    const resolved = await this.resolveSelection(tx, target);

    if (canonicalTarget({ ...resolved, name: target.name }) !== canonicalTarget(target))
      throw featureErrors.notFound('Captured exact content is unavailable');
  }

  /** Whether an exact input is still its owner's current content. */
  async inputIsCurrent(tx: Transaction, input: SelectionReference): Promise<boolean> {
    if (input.kind === 'page') {
      const version = await this.pages.versionInTransaction(tx, input.versionId);

      return (
        (await this.pages.pageInTransaction(tx, { id: version.pageId })).headVersionId ===
        version.id
      );
    }

    const current = await this.sources.currentExtractionInTransaction(tx, input.sourceId);

    return (
      current !== null &&
      current.revision === input.revision &&
      current.snapshotId === input.snapshotId
    );
  }

  async resolveTargets(
    tx: Transaction,
    targets: readonly NoteSelectionTarget[]
  ): Promise<ResolvedSelection[]> {
    if (
      new Set(targets.map((target) => selectionReferenceKey(target.input))).size !== targets.length
    )
      throw featureErrors.invalidInput('Duplicate selected version');

    const resolved = await Array.fromAsync(targets, async (target) =>
      this.resolveSelection(tx, target)
    );

    if (resolved.reduce((sum, item) => sum + item.excerpts.length, 0) > 200)
      throw featureErrors.notEnough('Active note context has too many passages');

    if (
      resolved.reduce(
        (sum, item) => sum + item.excerpts.reduce((n, excerpt) => n + excerpt.text.length, 0),
        0
      ) > 100000
    )
      throw featureErrors.notEnough('Active note context exceeds limit');

    return resolved;
  }

  /** Exact public content of a selection target. */
  async resolveSelection(tx: Transaction, target: NoteSelectionTarget): Promise<ResolvedSelection> {
    const content = await this.exactContent(tx, target);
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
      throw featureErrors.invalidInput('Invalid selected blocks');

    const seen = new Set<string>();
    const excerpts = spans.map((range) => {
      const key = `${range.blockId}:${range.start}:${range.end}`;

      if (!validBlockTextRange(document, range) || range.start === range.end || seen.has(key))
        throw featureErrors.invalidInput('Invalid selected range');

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
      throw featureErrors.invalidInput('Selected content has no text');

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
  async activeNoteTargets(
    tx: Transaction,
    noteId: NoteId,
    scope: ActiveScope = {}
  ): Promise<NoteSelectionTarget[]> {
    const ids = await this.repository.membership(tx, noteId, scope);
    const targets: NoteSelectionTarget[] = [];

    for (const id of ids.pages) {
      const version = (await this.pages.pageInTransaction(tx, { id })).version;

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
      const extraction = await this.sources.currentExtractionInTransaction(tx, id);

      if (!extraction) {
        if (scope.deferPendingAttachments && ids.deferredSourceIds.includes(id)) continue;

        throw featureErrors.notEnough('A note source is still being processed');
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
  ): Promise<NoteMessageSnapshot[]> {
    return this.repository.history(tx, noteId, through, threadRoot, allowEmpty, policy);
  }

  async notebookBody(tx: Transaction, noteId: NoteId): Promise<NoteMessageSnapshot | undefined> {
    return readNotebookBody(tx, noteId);
  }

  /** Complete title context while an assistant reply may still be generating. */
  async titleHistory(tx: Transaction, noteId: NoteId): Promise<NoteMessageSnapshot[]> {
    const body = await readNotebookBody(tx, noteId);

    if (body) return body.text.length <= historyLimit ? [body] : [];

    const merged = await this.repository.isMerged(tx, noteId);

    return this.repository.history(tx, noteId, undefined, undefined, merged, {
      pendingAssistant: 'omit',
      bounded: merged
    });
  }

  private async captureHistory(
    tx: Transaction,
    input: CaptureInput
  ): Promise<NoteMessageSnapshot[]> {
    if (input.authoredOnly) {
      const body = await readNotebookBody(tx, input.noteId);

      if (body) return [body];
    }

    let history = await this.repository.history(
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
      const messageId = await this.repository.threadRootMessage(tx, input.threadRoot);

      if (messageId === null) throw featureErrors.notFound('Thread root is unavailable');

      const root = await this.repository.root(tx, input.noteId, messageId);
      const size = root.text.length + history.reduce((n, item) => n + item.text.length, 0);

      if (size > historyLimit) throw featureErrors.notEnough('Thread context exceeds limit');

      history = [root, ...history];
    }

    if (
      input.throughMessageId !== undefined &&
      history.at(-1)?.messageId !== input.throughMessageId
    )
      throw featureErrors.invalidInput('Note boundary is unavailable in this scope');

    return history;
  }

  /** Union exact selected passages without duplicating shared source versions. */
  private async resolveCombinedTargets(
    tx: Transaction,
    targets: readonly NoteSelectionTarget[]
  ): Promise<ResolvedSelection[]> {
    const grouped = new Map<string, ResolvedSelection[]>();

    for (const target of targets) {
      const key = selectionReferenceKey(target.input);

      grouped.set(key, [...(grouped.get(key) ?? []), await this.resolveSelection(tx, target)]);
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

  private async exactContent(tx: Transaction, target: NoteSelectionTarget) {
    const input = target.input;

    if (input.kind === 'source')
      return { ...(await this.sources.extractionInTransaction(tx, input)), pageId: null };

    const version = await this.pages.versionInTransaction(tx, input.versionId);

    if (version.status !== 'published')
      throw featureErrors.invalidInput('Selected authored version is unpublished');

    const page = await this.pages.pageInTransaction(tx, { id: version.pageId });

    return { ...version, pageId: page.id, name: page.title };
  }

  /** Retired intents and retired generation correlations make a capture unavailable. */
  private async assertAvailable(
    tx: Transaction,
    requestId: string,
    actionable: boolean
  ): Promise<void> {
    if (await this.repository.requestRetired(tx, requestId))
      throw featureErrors.notFound('Captured input history is unavailable');

    if (actionable && (await generationRetired(tx, requestId)))
      throw featureErrors.notFound('Captured reply has been retired');
  }

  private async decodeContext(tx: Transaction, value: string): Promise<RunSelectionContext> {
    const snapshot = parseStored(runSelectionContextSchema, value);

    for (const id of [snapshot.noteId, ...(snapshot.additionalNoteIds ?? [])])
      if (await noteDeleting(tx, id)) throw featureErrors.notFound('Captured note is unavailable');

    for (const item of snapshot.messages)
      if (!(await this.repository.versionMatches(tx, item)))
        throw featureErrors.notFound('Captured note version is unavailable');

    return snapshot;
  }
}
