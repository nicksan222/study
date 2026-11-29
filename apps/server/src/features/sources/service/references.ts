/** @file Looks up sources and filters them by project. */

import type { ProjectId, SourceId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

export function belongsToProjectInTransaction(tx: Transaction, id: SourceId, projectId: ProjectId) {
  return tx.store(SourceStore).belongsToProject({ id, projectId });
}

export function sourceInTransaction(tx: Transaction, id: SourceId) {
  return tx.store(SourceStore).source(id);
}
