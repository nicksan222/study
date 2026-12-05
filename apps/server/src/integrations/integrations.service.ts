import { Injectable } from '@nestjs/common';
import {
  integrationImportIdSchema,
  integrationImportsInputSchema,
  previewIntegrationInputSchema,
  startIntegrationImportSchema,
  StudyError
} from '@study/contracts';
import type {
  ErrorKind,
  IntegrationImport,
  IntegrationImportId,
  IntegrationImportKey,
  IntegrationImportsInput,
  IntegrationNote,
  IntegrationPlan,
  IntegrationProvider,
  PreviewIntegrationInput,
  StartIntegrationImportInput
} from '@study/contracts';
import { integrationProvider, integrationProviders } from '@study/integrations';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { NotesService } from '../notes/notes.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { SourceConversionService, SourcesService } from '../sources/sources.service.ts';
import { IntegrationsRepository } from './integrations.repository.ts';

export interface ImportAttempt {
  readonly id: IntegrationImportId;
  readonly attempt: number;
}

/** An import attempt advanced by a workflow step, fenced by the step that owns it. */
export interface FencedImportAttempt extends ImportAttempt {
  readonly owner: AgentRunOwner;
}

export interface ImportItemPublication extends FencedImportAttempt {
  readonly key: string;
}

/** Settles an attempt; a workflow step that finishes the import passes its `owner` as a fence. */
export interface ImportSettlement extends ImportAttempt {
  readonly errorKind: ErrorKind | null;
  readonly key?: string;
  readonly owner?: AgentRunOwner;
}

const changes = ['integrations'] as const;

const publication = ['integrations', 'notes', 'pages', 'sources'] as const;

const hash = (value: string) => new Bun.CryptoHasher('sha256').update(value).digest('hex');

const identity = (state: IntegrationImport, key: string) =>
  hash(JSON.stringify([state.providerId, state.sourceKey, String(state.projectId), key]));

/** Hashes original files once, including shared attachments, per note. */
function importFingerprints(plan: IntegrationPlan): Record<string, string> {
  const files = new Map(plan.files.map((file) => [file.path, hash(file.content)]));

  return Object.fromEntries(
    plan.notes.map((note) => [
      note.key,
      hash(
        JSON.stringify([
          note,
          [note.key, ...note.attachments].map((path) => [path, files.get(path)])
        ])
      )
    ])
  );
}

/** Link destination availability is part of fidelity, even when the original bytes are unchanged. */
function resolvedFingerprint(state: IntegrationImport, note: IntegrationNote, content: string) {
  const destinations = note.links.map((link) => {
    const target = state.items.find(
      (item) => item.key === link.target && item.status !== 'excluded'
    );

    return [link.target, target?.noteId?.toString() ?? null];
  });

  return hash(JSON.stringify([content, destinations]));
}

function linkedText(note: IntegrationNote, state: IntegrationImport): string {
  let text = note.text;

  for (const link of [...note.links].sort((a, b) => b.start - a.start)) {
    const target = state.items.find((item) => item.key === link.target);

    if (!target?.noteId || target.status === 'excluded') continue;

    const label = link.label.replaceAll('[', '\\[').replaceAll(']', '\\]');
    const fragment = link.fragment ? `#${encodeURIComponent(link.fragment)}` : '';

    text = `${text.slice(0, link.start)}[${label}](/note/${target.noteId}${fragment})${text.slice(link.end)}`;
  }

  return text;
}

function importPlan(input: PreviewIntegrationInput): IntegrationPlan {
  const capability = integrationProvider(input.providerId).capabilities.import;

  if (!capability) throw new StudyError('unsupported', 'Provider does not support import');

  try {
    return capability.plan(input);
  } catch (cause) {
    if (cause instanceof StudyError) throw cause;

    throw new StudyError('invalid_input', 'Invalid integration content', { cause });
  }
}

function required(state: IntegrationImport | undefined): IntegrationImport {
  if (!state) throw new StudyError('not_found', 'Integration import missing');

  return state;
}

/**
 * Imports notes from external tools. A preview stages the provider's plan; starting it requests
 * the import workflow, which reserves a note per item, then publishes each note's files and page
 * with an identity receipt so repeated imports skip unchanged notes and report changed ones.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: IntegrationsRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly clock: Clock,
    private readonly notes: NotesService,
    private readonly conversion: SourceConversionService,
    private readonly sources: SourcesService,
    private readonly pages: PagesService
  ) {}

  providers(): IntegrationProvider[] {
    return integrationProviders();
  }

  previewImport(input: PreviewIntegrationInput): IntegrationImport {
    const parsed = previewIntegrationInputSchema.safeParse(input);

    if (!parsed.success)
      throw new StudyError('invalid_input', 'Invalid integration import', { cause: parsed.error });

    const plan = importPlan(parsed.data);
    const fingerprints = importFingerprints(plan);
    const state: IntegrationImport = {
      id: integrationImportIdSchema.parse(crypto.randomUUID()),
      providerId: parsed.data.providerId,
      sourceKey: parsed.data.sourceKey,
      status: 'preview',
      projectId: null,
      attempt: 0,
      warnings: plan.warnings,
      errorKind: null,
      items: plan.notes.map((note) => ({
        key: note.key,
        title: note.title,
        status: 'pending',
        noteId: null,
        errorKind: null
      }))
    };

    return this.database.transaction(changes, (tx) => {
      this.repository.stage(tx, { state, plan, fingerprints }, this.clock.now());

      return state;
    });
  }

  /** Confirms a preview with its destination and exclusions; repeating the same request is accepted. */
  startImport(input: StartIntegrationImportInput): IntegrationImport {
    const { id, projectId = null, excludedKeys } = startIntegrationImportSchema.parse(input);
    const excluded = new Set(excludedKeys);

    return this.changeImport(id, (tx, state) => {
      if (excludedKeys.some((key) => !state.items.some((item) => item.key === key)))
        throw new StudyError('invalid_input', 'Unknown excluded import item');

      if (state.status !== 'preview') {
        const sameSelection = state.items.every(
          (item) => (item.status === 'excluded') === excluded.has(item.key)
        );

        if (state.projectId !== projectId || !sameSelection)
          throw new StudyError('invalid_input', 'Import request differs from its receipt');

        return state;
      }

      return this.request(tx, {
        ...state,
        projectId,
        attempt: 1,
        status: 'running',
        items: state.items.map((item) =>
          excluded.has(item.key) ? { ...item, status: 'excluded' } : item
        )
      });
    });
  }

  import({ id }: IntegrationImportKey): IntegrationImport {
    return this.database.read((tx) => required(this.repository.state(tx, id)));
  }

  /** Most recently previewed imports first. */
  imports(input: IntegrationImportsInput): IntegrationImport[] {
    const { limit } = integrationImportsInputSchema.parse(input);

    return this.database.read((tx) => this.repository.states(tx, limit));
  }

  cancelImport({ id }: IntegrationImportKey): IntegrationImport {
    return this.changeImport(id, (tx, state) => {
      if (state.status !== 'preview' && state.status !== 'running' && state.status !== 'failed')
        return state;

      const next: IntegrationImport = { ...state, status: 'cancelled' };

      this.repository.progress(tx, next);

      return next;
    });
  }

  /** Requests a new attempt of a failed or cancelled import; failed items are tried again. */
  retryImport({ id }: IntegrationImportKey): IntegrationImport {
    return this.changeImport(id, (tx, state) => {
      if ((state.status !== 'failed' && state.status !== 'cancelled') || state.attempt === 0)
        throw new StudyError('invalid_input', 'Import is not retryable');

      return this.request(tx, {
        ...state,
        status: 'running',
        errorKind: null,
        attempt: state.attempt + 1,
        items: state.items.map((item) =>
          item.status === 'failed' ? { ...item, status: 'pending', errorKind: null } : item
        )
      });
    });
  }

  /**
   * Reserves a destination note for every pending item, then marks items whose receipt shows
   * they were already published as unchanged or in conflict.
   */
  reserveImport(input: FencedImportAttempt): IntegrationImport {
    return this.advance(input, (tx, state) => {
      const reserved = this.reserveDestinations(tx, state);

      return {
        ...reserved,
        items: reserved.items.map((item) => {
          if (item.status !== 'pending') return item;

          const staged = this.repository.note(tx, reserved.id, item.key);
          const receipt = this.repository.receipt(tx, identity(reserved, item.key));

          if (!staged || !receipt)
            throw new StudyError('internal', 'Import reservation is unavailable');

          const expected = resolvedFingerprint(reserved, staged.note, staged.fingerprint);

          if (receipt.importId === reserved.id && receipt.noteId) {
            this.repository.retainReceipt(tx, { ...receipt, fingerprint: expected });

            return item;
          }

          const unchanged =
            receipt.fingerprint === expected && receipt.noteId !== null && receipt.pageId !== null;

          return { ...item, status: unchanged ? 'unchanged' : 'conflict' };
        })
      };
    });
  }

  /** Publishes one note's files, attachment message and page with its receipt in one commit. */
  publishImportItem(input: ImportItemPublication): IntegrationImport {
    return this.advance(input, (tx, state) => {
      const item = state.items.find((entry) => entry.key === input.key);

      if (!item || item.status !== 'pending') return state;

      if (!item.noteId) throw new StudyError('invalid_input', 'Import destination is unavailable');

      const content = this.repository.content(tx, state.id, input.key);

      if (!content) throw new StudyError('internal', 'Import content is unavailable');

      const sources = content.files.map((file) => {
        const source = file.sourceId
          ? this.sources.sourceInTransaction(tx, file.sourceId)
          : this.sources.createImportedInTransaction(tx, {
              name: file.path.split('/').at(-1)!,
              bytes: Uint8Array.fromBase64(file.content),
              projectId: state.projectId
            });

        this.repository.retainSource(tx, state.id, file.path, source.id);

        return source;
      });

      this.notes.postMessageInTransaction(tx, {
        noteId: item.noteId,
        text: '',
        sourceIds: sources.map((source) => source.id),
        requestReply: false
      });
      const page = this.pages.createInTransaction(tx, {
        createKey: `integration:${state.id}:${hash(input.key)}`,
        title: content.note.title,
        document: this.conversion.decodeImportedMarkdown(
          new TextEncoder().encode(linkedText(content.note, state))
        ),
        inputs: sources.map((source) => ({
          kind: 'source' as const,
          sourceId: source.id,
          revision: 1n,
          snapshotId: null
        })),
        citations: [],
        noteId: item.noteId,
        ...(state.projectId === null ? {} : { projectId: state.projectId })
      });

      this.repository.retainReceipt(tx, {
        identity: identity(state, input.key),
        fingerprint: resolvedFingerprint(state, content.note, content.fingerprint),
        importId: state.id,
        noteId: item.noteId,
        pageId: page.id
      });

      return {
        ...state,
        items: state.items.map((entry) =>
          entry.key === input.key ? { ...entry, status: 'imported' } : entry
        )
      };
    });
  }

  /** Completes a running attempt, or fails it and the item that was being published. */
  settleImport(input: ImportSettlement): IntegrationImport {
    return this.advance(input, (_tx, state) => ({
      ...state,
      status: input.errorKind ? 'failed' : 'completed',
      errorKind: input.errorKind,
      items: state.items.map((item) =>
        item.key === input.key ? { ...item, status: 'failed', errorKind: input.errorKind } : item
      )
    }));
  }

  private changeImport(
    id: IntegrationImportId,
    update: (tx: Transaction, state: IntegrationImport) => IntegrationImport
  ): IntegrationImport {
    return this.database.transaction(changes, (tx) =>
      update(tx, required(this.repository.state(tx, id)))
    );
  }

  private request(tx: Transaction, state: IntegrationImport): IntegrationImport {
    this.repository.progress(tx, state);
    this.outbox.emit(tx, {
      type: 'IntegrationImportRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: state.id,
      inputVersion: state.attempt,
      depth: 0,
      importId: state.id,
      attempt: state.attempt
    });

    return state;
  }

  /** Applies `change` only while `input` is the running attempt; a fenced step must still own it. */
  private advance(
    input: ImportAttempt & { readonly owner?: AgentRunOwner },
    change: (tx: Transaction, state: IntegrationImport) => IntegrationImport
  ): IntegrationImport {
    return this.database.transaction(publication, (tx) => {
      const state = required(this.repository.state(tx, input.id));

      if (state.status !== 'running' || state.attempt !== input.attempt) return state;

      if (input.owner) this.retirement.assertActive(tx, input.owner);

      const next = change(tx, state);

      this.repository.progress(tx, next);

      return next;
    });
  }

  private reserveDestinations(tx: Transaction, state: IntegrationImport): IntegrationImport {
    return {
      ...state,
      items: state.items.map((item) => {
        if (item.status !== 'pending') return item;

        const receipt = this.repository.receipt(tx, identity(state, item.key));

        if (receipt) return { ...item, noteId: receipt.noteId };

        const note = this.notes.createNoteInTransaction(tx, {
          title: item.title,
          ...(state.projectId === null ? {} : { project: state.projectId })
        });

        this.repository.retainReceipt(tx, {
          identity: identity(state, item.key),
          fingerprint: '',
          importId: state.id,
          noteId: note.id,
          pageId: null
        });

        return { ...item, noteId: note.id };
      })
    };
  }
}
