/** @file Retires practice slots and answers tied to exact historical or deleted Material versions. */

import type { MaterialId, MaterialVersionId } from '@study/contracts';
import { eq, inArray, sql } from '@study/db';
import * as s from '@study/db';
import { impactToken } from '@study/server';
import type { StoreResources } from '@study/server';

type VersionIds = readonly MaterialVersionId[];

/** Material retirement row access over one transaction; Learning retires only what accepted Material scope owns. */
export function makeMaterialRetirementRows({ db }: StoreResources) {
  function inspect(versions: VersionIds) {
    const attempts = db.orm
      .select({ id: s.material_quiz_attempts.id, versionId: s.material_quiz_attempts.version_id })
      .from(s.material_quiz_attempts)
      .where(inArray(s.material_quiz_attempts.version_id, versions))
      .all();

    const slots = db.orm
      .select()
      .from(s.learning_practice_slots)
      .all()
      .filter((slot) => slot.version_id !== null && versions.includes(slot.version_id));

    const events = db.orm
      .select({ eventId: s.workflowEvents.eventId, correlationId: s.workflowEvents.correlationId })
      .from(s.workflowEvents)
      .where(
        inArray(
          sql<string>`json_extract(${s.workflowEvents.payload}, '$.attemptId')`,
          attempts.map((a) => String(a.id))
        )
      )
      .all();

    return {
      attempts,
      slots,
      events,
      requestIds: [...new Set([...slots.map((p) => p.id), ...events.map((e) => e.correlationId)])]
    };
  }

  function cancelSlots(versions: VersionIds) {
    const { slots, requestIds } = inspect(versions);

    for (const p of slots) {
      db.orm
        .delete(s.learning_practice_inputs)
        .where(eq(s.learning_practice_inputs.slot_id, p.id))
        .run();
      const ownsOutput = p.version_id !== null && versions.includes(p.version_id);

      db.orm
        .update(s.learning_practice_slots)
        .set({
          status: 'cancelled',
          ...(ownsOutput ? { version_id: null, attempt_id: null } : {})
        })
        .where(eq(s.learning_practice_slots.id, p.id))
        .run();
    }

    return requestIds;
  }

  function scrubVersions(versions: VersionIds) {
    db.orm
      .delete(s.material_quiz_attempts)
      .where(inArray(s.material_quiz_attempts.version_id, versions))
      .run();

    db.orm
      .delete(s.material_card_reviews)
      .where(inArray(s.material_card_reviews.version_id, versions))
      .run();
  }

  const versionIds = (ids: readonly MaterialId[]) =>
    db.orm
      .select()
      .from(s.material_versions)
      .where(inArray(s.material_versions.material_id, [...ids]))
      .all()
      .map((v) => v.id);

  return {
    /** What retiring these versions would change, as an impact token and affected requests. */
    inspectMaterialHistory(ids: VersionIds) {
      const value = inspect(ids);

      return { token: impactToken(value), requestIds: value.requestIds };
    },

    prepareMaterialHistory: cancelSlots,

    scrubMaterialHistory: scrubVersions,

    prepareMaterialDeletion: (ids: readonly MaterialId[]) => cancelSlots(versionIds(ids)),

    scrubMaterialDeletion(ids: readonly MaterialId[]) {
      scrubVersions(versionIds(ids));

      const cards = db.orm
        .select()
        .from(s.material_card_identities)
        .where(inArray(s.material_card_identities.material_id, [...ids]))
        .all();

      db.orm
        .delete(s.material_card_schedules)
        .where(
          inArray(
            s.material_card_schedules.card_id,
            cards.map((c) => c.id)
          )
        )
        .run();
    }
  };
}
