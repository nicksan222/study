import { Injectable } from '@nestjs/common';

import type { WorkflowEventType } from '#api/events';
import type { ShortId, SourceId } from '#api/ids';
import { BackupParticipant } from '#core/backups';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { OutboxService } from '#core/outbox';
import { stringify, WorkflowControlService, WorkflowRetirementService } from '#core/workflows';
import { MaterialsService } from '#materials';
import { SourcesService } from '#sources';

import type {
  ComposeShortInput,
  CreateShortsInput,
  RedrawShortInput,
  ShortRequestKey
} from './dto/shorts.dto.ts';
import type { ShortsAvailability } from './entities/short.entity.ts';
import * as shortErrors from './errors.ts';
import { ShortRenderer } from './rendering/support/short-renderer.ts';
import { needsPictures } from './scenes/support/sequences.ts';
import { ShortPublicationService } from './short-publication.service.ts';
import { ShortWorkService } from './short-work.service.ts';
import { ShortWritingService } from './short-writing.service.ts';
import { ShortsRepository } from './shorts.repository.ts';
import { neededChanges, ScriptCheck } from './support/script-check.ts';
import { isDrawable, numbersOf } from './support/short-picture.ts';
import { requestView, shortView } from './support/short-view.ts';
import { shortsGuide } from './support/shorts-guide.ts';

const changes = ['shorts'] as const;

const shortsEvents: readonly WorkflowEventType[] = ['ShortsRequested', 'ShortRenderRequested'];

@BackupParticipant()
@Injectable()
export class ShortsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly shorts: ShortsRepository,
    private readonly publication: ShortPublicationService,
    private readonly materials: MaterialsService,
    private readonly sources: SourcesService,
    private readonly writing: ShortWritingService,
    private readonly work: ShortWorkService,
    private readonly renderer: ShortRenderer,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly control: WorkflowControlService,
    private readonly clock: Clock
  ) {}

  /** Asks Study's writers for shorts; they appear in the feed as they are drawn. */
  async create(input: CreateShortsInput): Promise<ShortRequestKey> {
    await this.requireRenderer();

    const textual = !needsPictures(input.sequence);

    return this.database.transaction(changes, async (tx) => {
      await this.materials.validateContentInputsInTransaction(
        tx,
        input.inputs,
        input.projectId,
        textual
      );

      return this.requestInTransaction(tx, input);
    });
  }

  /** Stores a request whose material was checked and asks Study's writers for its shorts. */
  async requestInTransaction(tx: Transaction, input: CreateShortsInput): Promise<ShortRequestKey> {
    const requestId = crypto.randomUUID();

    await this.insertRequest(tx, requestId, input);
    await this.requestScripts(tx, requestId, requestId);

    return { requestId };
  }

  /**
   * Publishes a script that is already written, without asking a model. Each scene is checked
   * against its preset here, and the error says what to fix so the caller can try again.
   */
  async compose({ title, scenes, ...input }: ComposeShortInput): Promise<ShortRequestKey> {
    await this.requireRenderer();

    const { pictures = [], inputs = [] } = input;
    const language = await this.writing.language();
    const checked = new ScriptCheck(numbersOf(pictures), language).script({
      title,
      scenes: [...scenes]
    });
    const { script } = checked;

    if (!script) throw shortErrors.invalidInput(neededChanges(checked));

    await this.requirePictures(pictures);

    const requestId = crypto.randomUUID();

    return this.database.transaction(changes, async (tx) => {
      await this.materials.validateContentInputsInTransaction(tx, inputs, input.projectId);
      await this.insertRequest(tx, requestId, { ...input, inputs, topic: script.title });
      await this.publication.publishInTransaction(tx, {
        requestId,
        style: input.style,
        language,
        pictures,
        scripts: [script]
      });

      return { requestId };
    });
  }

  guide() {
    return shortsGuide();
  }

  async get(id: ShortId) {
    return shortView(await this.database.read(async (tx) => this.requireShort(tx, id)));
  }

  async requests() {
    return (await this.database.read(async (tx) => this.shorts.openRequests(tx))).map(requestView);
  }

  async video(id: ShortId) {
    return this.file(id, 'video');
  }

  async poster(id: ShortId) {
    return this.file(id, 'poster');
  }

  async redraw({ id, style }: RedrawShortInput): Promise<void> {
    await this.requireRenderer();
    await this.database.transaction(changes, async (tx) => {
      const { short } = await this.requireShort(tx, id);
      const eventId = crypto.randomUUID();

      await this.shorts.updateShort(tx, id, { style, event_id: eventId, error_kind: null });
      await this.publication.requestVideo(tx, { id, requestId: short.request_id, eventId });
    });
    this.work.stop(id);
  }

  async retry(requestId: string): Promise<void> {
    await this.requireRenderer();
    await this.database.transaction(changes, async (tx) => {
      const request = await this.shorts.request(tx, requestId);

      if (!request) throw shortErrors.notFound();

      if (!request.error_kind) return;

      const eventId = crypto.randomUUID();

      await this.shorts.restartRequest(tx, requestId, eventId);
      await this.requestScripts(tx, requestId, eventId);
    });
  }

  /** Deletes one short; its request goes with the last of them. */
  async delete(id: ShortId): Promise<boolean> {
    const found = await this.database.transaction(changes, async (tx) => {
      const details = await this.shorts.find(tx, id);

      if (!details) return undefined;

      const isLast = !(await this.shorts.hasShorts(tx, details.request.id, id));

      if (!isLast) await this.shorts.deleteShort(tx, id);

      return { requestId: details.request.id, isLast };
    });

    if (!found) return false;

    if (found.isLast) return this.deleteRequest(found.requestId);

    this.work.stop(id);

    return true;
  }

  /**
   * Deletes a request with all its shorts, stops the work for it and removes what that work had
   * written down.
   */
  async deleteRequest(requestId: string): Promise<boolean> {
    const { deleted, runs } = await this.database.transaction(changes, async (tx) => ({
      runs: await this.retirement.retire(tx, [requestId], shortsEvents),
      deleted: await this.shorts.deleteRequest(tx, requestId)
    }));

    await Promise.all(runs.map(async (run) => this.control.terminate(run, 'Shorts deleted')));
    this.work.stop(requestId);
    await Promise.allSettled(runs.map(async (run) => this.control.result(run)));
    await this.database.transaction(['workflows'], (tx) => this.retirement.scrub(tx, [requestId]));

    return deleted;
  }

  /**
   * Shorts stay on this device: their videos can be made again and would soon outgrow a backup.
   * No sign of them is left, so a library that differs only in its shorts has nothing to sync.
   */
  async sanitizeBackup(tx: Transaction): Promise<void> {
    await this.retirement.forget(tx, shortsEvents);
    await this.shorts.deleteEverything(tx);
  }

  async validateBackup(tx: Transaction): Promise<boolean> {
    return this.shorts.isEmpty(tx);
  }

  async storage() {
    return this.database.read(async (tx) => this.shorts.storage(tx));
  }

  async availability(): Promise<ShortsAvailability> {
    return { available: await this.renderer.available() };
  }

  private async insertRequest(tx: Transaction, id: string, input: CreateShortsInput) {
    await this.shorts.insertRequest(tx, {
      id,
      project_id: input.projectId ?? null,
      topic: input.topic,
      inputs: stringify(input.inputs),
      style: input.style,
      sequence: input.sequence ?? null,
      event_id: id,
      error_kind: null,
      created_at: this.clock.unixSeconds()
    });
  }

  private async requestScripts(tx: Transaction, requestId: string, eventId: string) {
    await this.outbox.emit(tx, {
      type: 'ShortsRequested',
      eventId,
      causationId: null,
      correlationId: requestId,
      inputVersion: 1,
      depth: 0,
      requestId
    });
  }

  private async requireShort(tx: Transaction, id: ShortId) {
    const details = await this.shorts.find(tx, id);

    if (!details) throw shortErrors.notFound();

    return details;
  }

  /** Nothing asks for shorts whose videos this device could not draw. */
  async requireRenderer(): Promise<void> {
    if (!(await this.renderer.available())) throw shortErrors.unavailable();
  }

  private async requirePictures(pictures: readonly SourceId[]): Promise<void> {
    for (const id of new Set(pictures))
      if (!isDrawable(await this.sources.find({ id })))
        throw shortErrors.invalidInput(
          'Every picture must be a JPEG, PNG, WebP, GIF, BMP or AVIF image among the sources'
        );
  }

  private async file(id: ShortId, name: 'video' | 'poster') {
    const file = await this.database.read(async (tx) => this.shorts.file(tx, id, name));

    if (!file) throw shortErrors.notReady();

    return new Uint8Array(file);
  }
}
