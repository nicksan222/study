import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import { NotesService } from '../notes/notes.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { SourceConversionService, SourcesService } from '../sources/sources.service.ts';
import {
  integrationImportsInputSchema,
  startIntegrationImportSchema
} from './dto/integration-inputs.dto.ts';
import type {
  IntegrationImportKey,
  IntegrationImportsInput,
  PreviewIntegrationInput,
  StartIntegrationImportInput
} from './dto/integration-inputs.dto.ts';
import { integrationImportIdSchema } from './entities/integration-import.entity.ts';
import type {
  IntegrationImport,
  IntegrationImportId
} from './entities/integration-import.entity.ts';
import type { IntegrationNote, IntegrationPlan } from './entities/integration-plan.entity.ts';
import type { IntegrationProvider } from './entities/integration-provider.entity.ts';
import * as featureErrors from './errors.ts';
import { IntegrationImportPlanningService } from './integration-import-planning.service.ts';
import { IntegrationsRepository } from './integrations.repository.ts';
import type {
  ImportAttempt,
  FencedImportAttempt,
  ImportItemPublication,
  ImportSettlement
} from './integrations.service.types.ts';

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

function required(state: IntegrationImport | undefined): IntegrationImport {
  if (!state) throw featureErrors.notFound();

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
    private readonly planning: IntegrationImportPlanningService,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly clock: Clock,
    private readonly notes: NotesService,
    private readonly conversion: SourceConversionService,
    private readonly sources: SourcesService,
    private readonly pages: PagesService
  ) {}

  providers(): IntegrationProvider[] {
    return this.planning.providers();
  }

  async previewImport(input: PreviewIntegrationInput): Promise<IntegrationImport> {
    const { providerId, sourceKey, plan } = this.planning.preview(input);
    const fingerprints = importFingerprints(plan);
    const state: IntegrationImport = {
      id: integrationImportIdSchema.parse(crypto.randomUUID()),
      providerId,
      sourceKey,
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

    return this.database.transaction(changes, async (tx) => {
      await this.repository.stage(tx, { state, plan, fingerprints }, this.clock.now());

      return state;
    });
  }

  /** Confirms a preview with its destination and exclusions; repeating the same request is accepted. */
  async startImport(input: StartIntegrationImportInput): Promise<IntegrationImport> {
    const { id, projectId = null, excludedKeys } = startIntegrationImportSchema.parse(input);
    const excluded = new Set(excludedKeys);

    return this.changeImport(id, async (tx, state) => {
      if (excludedKeys.some((key) => !state.items.some((item) => item.key === key)))
        throw featureErrors.invalidInput('Unknown excluded import item');

      if (state.status !== 'preview') {
        const sameSelection = state.items.every(
          (item) => (item.status === 'excluded') === excluded.has(item.key)
        );

        if (state.projectId !== projectId || !sameSelection)
          throw featureErrors.invalidInput('Import request differs from its receipt');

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

  async import({ id }: IntegrationImportKey): Promise<IntegrationImport> {
    return this.database.read(async (tx) => required(await this.repository.state(tx, id)));
  }

  /** Most recently previewed imports first. */
  async imports(input: IntegrationImportsInput): Promise<IntegrationImport[]> {
    const { limit } = integrationImportsInputSchema.parse(input);

    return this.database.read((tx) => this.repository.states(tx, limit));
  }

  async cancelImport({ id }: IntegrationImportKey): Promise<IntegrationImport> {
    return this.changeImport(id, async (tx, state) => {
      if (state.status !== 'preview' && state.status !== 'running' && state.status !== 'failed')
        return state;

      const next: IntegrationImport = { ...state, status: 'cancelled' };

      await this.repository.progress(tx, next);

      return next;
    });
  }

  /** Requests a new attempt of a failed or cancelled import; failed items are tried again. */
  async retryImport({ id }: IntegrationImportKey): Promise<IntegrationImport> {
    return this.changeImport(id, async (tx, state) => {
      if ((state.status !== 'failed' && state.status !== 'cancelled') || state.attempt === 0)
        throw featureErrors.invalidInput('Import is not retryable');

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
  async reserveImport(input: FencedImportAttempt): Promise<IntegrationImport> {
    return this.advance(input, async (tx, state) => {
      const reserved = await this.reserveDestinations(tx, state);

      return {
        ...reserved,
        items: await Array.fromAsync(reserved.items, async (item) => {
          if (item.status !== 'pending') return item;

          const staged = await this.repository.note(tx, reserved.id, item.key);
          const receipt = await this.repository.receipt(tx, identity(reserved, item.key));

          if (!staged || !receipt) throw featureErrors.importReservationUnavailable();

          const expected = resolvedFingerprint(reserved, staged.note, staged.fingerprint);

          if (receipt.importId === reserved.id && receipt.noteId) {
            await this.repository.retainReceipt(tx, { ...receipt, fingerprint: expected });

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
  async publishImportItem(input: ImportItemPublication): Promise<IntegrationImport> {
    return this.advance(input, async (tx, state) => {
      const item = state.items.find((entry) => entry.key === input.key);

      if (!item || item.status !== 'pending') return state;

      if (!item.noteId) throw featureErrors.invalidInput('Import destination is unavailable');

      const content = await this.repository.content(tx, state.id, input.key);

      if (!content) throw featureErrors.importContentUnavailable();

      const sources = await Array.fromAsync(content.files, async (file) => {
        const source = file.sourceId
          ? await this.sources.sourceInTransaction(tx, file.sourceId)
          : await this.sources.createImportedInTransaction(tx, {
              name: file.path.split('/').at(-1)!,
              bytes: Uint8Array.fromBase64(file.content),
              projectId: state.projectId
            });

        await this.repository.retainSource(tx, state.id, file.path, source.id);

        return source;
      });

      await this.notes.postMessageInTransaction(tx, {
        noteId: item.noteId,
        text: '',
        sourceIds: sources.map((source) => source.id),
        requestReply: false
      });
      const page = await this.pages.createInTransaction(tx, {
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

      await this.repository.retainReceipt(tx, {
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
  async settleImport(input: ImportSettlement): Promise<IntegrationImport> {
    return this.advance(input, (_tx, state) => ({
      ...state,
      status: input.errorKind ? 'failed' : 'completed',
      errorKind: input.errorKind,
      items: state.items.map((item) =>
        item.key === input.key ? { ...item, status: 'failed', errorKind: input.errorKind } : item
      )
    }));
  }

  private async changeImport(
    id: IntegrationImportId,
    update: (
      tx: Transaction,
      state: IntegrationImport
    ) => IntegrationImport | Promise<IntegrationImport>
  ): Promise<IntegrationImport> {
    return this.database.transaction(changes, async (tx) =>
      update(tx, required(await this.repository.state(tx, id)))
    );
  }

  private async request(tx: Transaction, state: IntegrationImport): Promise<IntegrationImport> {
    await this.repository.progress(tx, state);
    await this.outbox.emit(tx, {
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
  private async advance(
    input: ImportAttempt & { readonly owner?: AgentRunOwner },
    change: (
      tx: Transaction,
      state: IntegrationImport
    ) => IntegrationImport | Promise<IntegrationImport>
  ): Promise<IntegrationImport> {
    return this.database.transaction(publication, async (tx) => {
      const state = required(await this.repository.state(tx, input.id));

      if (state.status !== 'running' || state.attempt !== input.attempt) return state;

      if (input.owner) await this.retirement.assertActive(tx, input.owner);

      const next = await change(tx, state);

      await this.repository.progress(tx, next);

      return next;
    });
  }

  private async reserveDestinations(
    tx: Transaction,
    state: IntegrationImport
  ): Promise<IntegrationImport> {
    return {
      ...state,
      items: await Array.fromAsync(state.items, async (item) => {
        if (item.status !== 'pending') return item;

        const receipt = await this.repository.receipt(tx, identity(state, item.key));

        if (receipt) return { ...item, noteId: receipt.noteId };

        const note = await this.notes.createNoteInTransaction(tx, {
          title: item.title,
          ...(state.projectId === null ? {} : { project: state.projectId })
        });

        await this.repository.retainReceipt(tx, {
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
