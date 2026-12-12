import { projectIdSchema } from '@study/server/api';
import type { ProjectId } from '@study/server/api';
import { useSearch } from '@tanstack/react-router';

/** A subject from search already validated by `validateSearch`, as a project ID. */
export const searchProjectId = (project: string | undefined) =>
  project ? projectIdSchema.parse(BigInt(project)) : undefined;

/** The search that scopes a link to a subject, or to no subject. */
export const projectSearch = (project: ProjectId | string | null | undefined) =>
  project ? { project: String(project) } : {};

/** The requested subject when an item belongs to it, otherwise the item's first subject. */
export const preferredProject = (projectIds: readonly ProjectId[], requested: string | undefined) =>
  projectIds.find((id) => String(id) === requested) ?? projectIds[0];

/** The validated subject from the root search as a project ID. */
export function useSearchProject() {
  const { project } = useSearch({ from: '__root__' });

  return searchProjectId(project);
}
