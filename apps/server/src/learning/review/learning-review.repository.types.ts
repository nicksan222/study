import type { MaterialId, ProjectId } from '../../api/ids.ts';

/** The cards a review session offers, in one collection or one material. */
export interface Eligibility {
  readonly projectId?: ProjectId;
  readonly materialId?: MaterialId;
  readonly before?: bigint;
  readonly newCardsPerDay: number;
}
