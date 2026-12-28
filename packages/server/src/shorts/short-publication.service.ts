import { Injectable } from '@nestjs/common';
import { text } from '@study/localization';

import type { ErrorKind } from '#api/errors';
import type { ShortId } from '#api/ids';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { OutboxService } from '#core/outbox';
import { stringify, WorkflowRetirementService } from '#core/workflows';
import type { AgentRunOwner } from '#core/workflows';

import { shortStyleSchema } from './drawing/style.ts';
import { readingSeconds } from './drawing/timeline.ts';
import { shortLanguageSchema } from './entities/short.entity.ts';
import type { ShortRequest } from './entities/short.entity.ts';
import { pagesOf, splitIntoParts } from './scenes/pages.ts';
import type { Page } from './scenes/pages.ts';
import { ShortsRepository } from './shorts.repository.ts';
import type { NewShort, RenderClaim } from './shorts.repository.types.ts';
import type {
  ShortDrawing,
  ShortScript,
  ShortScripts,
  ShortVideo
} from './shorts.service.types.ts';
import { requestView, storedPages, storedPictures } from './support/short-view.ts';

/** One asking of a request; asking again makes a new one. */
export interface RequestClaim {
  readonly id: string;
  readonly eventId: string;
}

const changes = ['shorts'] as const;

/** Turns finished scripts into stored shorts, and stored shorts into videos. */
@Injectable()
export class ShortPublicationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly shorts: ShortsRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly clock: Clock
  ) {}

  /** What to write for a claim, or nothing once the request was deleted or asked again. */
  async request({ id, eventId }: RequestClaim): Promise<ShortRequest | undefined> {
    const row = await this.database.read(async (tx) => this.shorts.request(tx, id));

    return row?.event_id === eventId ? requestView(row) : undefined;
  }

  /** Publishes what a run wrote, once, unless the request was deleted or asked again meanwhile. */
  async publish(scripts: ShortScripts, eventId: string, owner: AgentRunOwner): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);

      const request = await this.shorts.request(tx, scripts.requestId);

      if (request?.event_id !== eventId) return;
      if (await this.shorts.hasShorts(tx, scripts.requestId)) return;
      await this.publishInTransaction(tx, scripts);
    });
  }

  /**
   * Stores every part of every script and asks for its video. The feed reads the newest short
   * first, so the last part is stored first and the parts of a series play in order.
   */
  async publishInTransaction(tx: Transaction, scripts: ShortScripts): Promise<void> {
    const parts = scripts.scripts.flatMap((script) => partsOf(script, scripts));

    for (const [position, part] of [...parts.entries()].toReversed())
      await this.store(tx, scripts, part, position);
  }

  async failRequest(claim: RequestClaim, kind: ErrorKind, owner: AgentRunOwner) {
    await this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);
      await this.shorts.failRequest(tx, claim, kind);
    });
  }

  /** What to draw for a claim, or nothing once the short was deleted or asked again. */
  async drawing(claim: RenderClaim): Promise<ShortDrawing | undefined> {
    const row = await this.database.read(async (tx) => this.shorts.claimed(tx, claim));

    return (
      row && {
        style: shortStyleSchema.parse(row.style),
        language: shortLanguageSchema.parse(row.language),
        pages: storedPages(row.pages),
        pictures: storedPictures(row.pictures)
      }
    );
  }

  async saveVideo(claim: RenderClaim, video: ShortVideo, owner: AgentRunOwner): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);

      if (!(await this.shorts.claimed(tx, claim))) return;
      await this.shorts.saveVideo(tx, {
        short_id: claim.id,
        video: video.video,
        poster: video.poster,
        duration_ms: BigInt(Math.round(video.seconds * 1000)),
        voiced: video.voiced
      });
    });
  }

  async failVideo(claim: RenderClaim, kind: ErrorKind, owner: AgentRunOwner): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);

      if (await this.shorts.claimed(tx, claim))
        await this.shorts.updateShort(tx, claim.id, { error_kind: kind });
    });
  }

  async requestVideo(tx: Transaction, short: { requestId: string; id: ShortId; eventId: string }) {
    await this.outbox.emit(tx, {
      type: 'ShortRenderRequested',
      eventId: short.eventId,
      causationId: null,
      correlationId: short.requestId,
      inputVersion: 1,
      depth: 0,
      requestId: short.requestId,
      shortId: short.id
    });
  }

  private async store(tx: Transaction, scripts: ShortScripts, part: NewShort, position: number) {
    const eventId = crypto.randomUUID();
    const { id } = await this.shorts.insertShort(tx, {
      request_id: scripts.requestId,
      title: part.title,
      style: scripts.style,
      language: scripts.language,
      part: BigInt(part.part),
      parts: BigInt(part.parts),
      position: BigInt(position),
      pages: stringify(part.pages),
      pictures: stringify(scripts.pictures),
      event_id: eventId,
      created_at: this.clock.unixSeconds()
    });

    await this.requestVideo(tx, { requestId: scripts.requestId, id, eventId });
  }
}

function partsOf({ title, scenes }: ShortScript, { language }: ShortScripts): NewShort[] {
  const chapterOf = (part: number, parts: number) => ({
    scene: 'chapter' as const,
    say: text(language, 'ShortsChapter', { part, parts, title }),
    series: title,
    part,
    parts
  });
  const parts: Page[][] = splitIntoParts(pagesOf(scenes), readingSeconds, chapterOf);

  return parts.map((pages, index) => ({ title, part: index + 1, parts: parts.length, pages }));
}
