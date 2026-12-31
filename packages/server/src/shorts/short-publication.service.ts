import { Injectable } from '@nestjs/common';

import type { ErrorKind } from '#api/errors';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { OutboxService } from '#core/outbox';
import { stringify, WorkflowRetirementService } from '#core/workflows';
import type { AgentRunOwner } from '#core/workflows';

import { shortStyleSchema } from './entities/short-style.entity.ts';
import { shortLanguageSchema } from './entities/short.entity.ts';
import type { ShortRequest } from './entities/short.entity.ts';
import { ShortsRepository } from './shorts.repository.ts';
import type { NewShort, RenderClaim } from './shorts.repository.types.ts';
import type {
  RenderRequest,
  RequestClaim,
  ShortDrawing,
  ShortScripts,
  ShortVideo
} from './shorts.service.types.ts';
import { partsWithinLimit } from './support/short-parts.ts';
import { requestView, storedPages, storedPictures } from './support/short-view.ts';

const changes = ['shorts'] as const;

/** Every planner reads these titles, so a long feed names only its latest. */
const MOST_TITLES = 200;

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

  /** The titles the subject of a request has already, for its planner not to repeat. */
  async alreadyMade({ projectId }: ShortRequest): Promise<string[]> {
    if (projectId === undefined) return [];

    return this.database.read(async (tx) => this.shorts.titles(tx, projectId, MOST_TITLES));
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
   * first, so the last part is stored first and the parts of a series play in order. Their videos
   * are asked for in the order they play, so the first is ready first.
   */
  async publishInTransaction(tx: Transaction, scripts: ShortScripts): Promise<void> {
    const parts = partsWithinLimit(scripts);
    const asked = crypto.randomUUID();
    const stored: RenderRequest[] = [];

    for (const [position, part] of [...parts.entries()].toReversed()) {
      // Events asked for in the same moment are started in the order of their ids.
      const eventId = `${asked}:${String(position).padStart(4, '0')}`;

      stored.unshift(await this.store(tx, scripts, part, position, eventId));
    }

    for (const short of stored) await this.requestVideo(tx, short);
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

      const short = await this.shorts.claimed(tx, claim);

      if (!short) return;

      await this.shorts.saveVideo(tx, {
        short_id: claim.id,
        event_id: claim.eventId,
        style: short.style,
        duration_ms: BigInt(Math.round(video.seconds * 1000)),
        voiced: video.voiced,
        poster: video.poster,
        video: video.video
      });
    });
  }

  /** Records a failure. A short that was drawn before goes back to the video it still has. */
  async failVideo(claim: RenderClaim, kind: ErrorKind, owner: AgentRunOwner): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);

      if (!(await this.shorts.claimed(tx, claim))) return;

      const drawn = await this.shorts.drawn(tx, claim.id);

      await this.shorts.updateShort(tx, claim.id, { ...drawn, error_kind: kind });
    });
  }

  async requestVideo(tx: Transaction, short: RenderRequest): Promise<void> {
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

  private async store(
    tx: Transaction,
    scripts: ShortScripts,
    part: NewShort,
    position: number,
    eventId: string
  ): Promise<RenderRequest> {
    const { id } = await this.shorts.insertShort(tx, {
      request_id: scripts.requestId,
      title: part.title,
      style: scripts.style,
      language: scripts.language,
      part: BigInt(part.part),
      parts: BigInt(part.parts),
      position: BigInt(position),
      left_out: BigInt(part.leftOut ?? 0),
      pages: stringify(part.pages),
      pictures: stringify(scripts.pictures),
      event_id: eventId,
      created_at: this.clock.unixSeconds()
    });

    return { requestId: scripts.requestId, id, eventId };
  }
}
