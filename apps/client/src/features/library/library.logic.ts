import type { MaterialSummaryDto, ProjectId } from '@study/server/api';

export type LibraryItem = { type: 'material'; value: MaterialSummaryDto };

export function libraryItems(
  materials: readonly MaterialSummaryDto[],
  project?: ProjectId
): LibraryItem[] {
  return materials
    .filter(
      (material) =>
        (!project || material.projectIds.includes(project)) &&
        (material.kind === 'flashcards' || material.kind === 'quiz')
    )
    .map((value): LibraryItem => ({ type: 'material', value }))
    .sort((a, b) =>
      a.value.updated_at === b.value.updated_at
        ? 0
        : a.value.updated_at > b.value.updated_at
          ? -1
          : 1
    );
}
