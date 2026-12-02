import { projectIdSchema } from '@study/contracts';
import { useSearch } from '@tanstack/react-router';

/** The validated subject from the root search as a project ID. */
export function useSearchProject() {
  const { project } = useSearch({ from: '__root__' });

  return project ? projectIdSchema.make(BigInt(project)) : undefined;
}
