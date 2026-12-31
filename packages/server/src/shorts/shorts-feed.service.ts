import { Injectable, Logger } from '@nestjs/common';

import type { ProjectId, ShortId } from '#api/ids';
import type { ContentInput } from '#api/inputs';
import { Clock } from '#core/clock';
import { DatabaseService, pageById } from '#core/database';
import type { Transaction } from '#core/database';
import { MaterialsService } from '#materials';

import type {
  MoreShorts,
  MoreShortsInput,
  ShortsPageInput,
  ShortsStart
} from './dto/shorts.dto.ts';
import * as shortErrors from './errors.ts';
import { ShortMaterialRepository } from './short-material.repository.ts';
import { ShortsRepository } from './shorts.repository.ts';
import { ShortsService } from './shorts.service.ts';
import { leastUsedFirst } from './support/least-used-material.ts';
import { requestView, shortView } from './support/short-view.ts';

const changes = ['shorts'] as const;

/** Few enough for a planner to read closely; the next request goes on with the others. */
const MATERIAL_PER_REQUEST = 4;

/** The endless feed of each subject: what it plays, what was watched and what comes next. */
@Injectable()
export class ShortsFeedService {
  private readonly logger = new Logger(ShortsFeedService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly shorts: ShortsRepository,
    private readonly material: ShortMaterialRepository,
    private readonly materials: MaterialsService,
    private readonly requests: ShortsService,
    private readonly clock: Clock
  ) {}

  async list(input: ShortsPageInput) {
    const rows = await this.database.read(async (tx) =>
      input.order === 'oldest' ? this.shorts.oldest(tx, input) : this.shorts.newest(tx, input)
    );

    return pageById(rows.map(shortView), input.limit);
  }

  async start(projectId: ProjectId): Promise<ShortsStart> {
    return this.database.read(async (tx) => ({ id: await this.shorts.start(tx, projectId) }));
  }

  async watched(id: ShortId): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      if (!(await this.shorts.find(tx, id))) throw shortErrors.notFound();

      await this.shorts.markWatched(tx, id, this.clock.unixSeconds());
    });
  }

  /**
   * Asks for more shorts about a subject, in the style it chose last. A subject waits for one
   * request at a time, and one that failed waits for the student: both are checked where the new
   * request is written, so asking twice at once never pays twice.
   */
  async more({ projectId, topic }: MoreShortsInput): Promise<MoreShorts> {
    await this.requests.requireRenderer();

    return this.database.transaction(changes, async (tx) => {
      const open = await this.shorts.openRequests(tx, projectId);

      if (open.length)
        return { outcome: open.some(({ error_kind }) => error_kind) ? 'failed' : 'underway' };

      const [latest] = await this.shorts.projectRequests(tx, projectId);

      if (!latest) return { outcome: 'not_started' };

      const inputs = await this.leastUsedMaterial(tx, projectId);

      if (!inputs.length) return { outcome: 'nothing_to_read' };

      const { style } = requestView(latest);

      await this.requests.requestInTransaction(tx, { projectId, topic, inputs, style });

      return { outcome: 'started' };
    });
  }

  private async leastUsedMaterial(tx: Transaction, projectId: ProjectId): Promise<ContentInput[]> {
    const candidates = leastUsedFirst(
      await this.material.candidates(tx, projectId),
      await this.shorts.usedInputs(tx, projectId),
      await this.material.pageOfVersions(tx, projectId)
    );
    const inputs: ContentInput[] = [];

    for (const candidate of candidates) {
      if (inputs.length === MATERIAL_PER_REQUEST) break;

      const input: ContentInput =
        candidate.kind === 'page' ? { kind: 'page', versionId: candidate.versionId } : candidate;

      if (await this.isReadable(tx, input, projectId)) inputs.push(input);
    }

    return inputs;
  }

  /** One source that went bad should not keep a subject from its other material. */
  private async isReadable(tx: Transaction, input: ContentInput, projectId: ProjectId) {
    try {
      await this.materials.validateContentInputsInTransaction(tx, [input], projectId, true);

      return true;
    } catch (error) {
      this.logger.warn(`Shorts skip a ${input.kind} that cannot be read: ${String(error)}`);

      return false;
    }
  }
}
