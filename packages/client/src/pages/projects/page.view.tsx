import type { ProjectId } from '@study/server/api';

import { SubjectPage, SubjectsEmpty } from '#client/features/collections/index.ts';

export function PageView({
  project,
  noSubjects = false
}: {
  project?: ProjectId;
  noSubjects?: boolean;
}) {
  if (project) return <SubjectPage key={String(project)} project={project} />;

  return noSubjects ? <SubjectsEmpty /> : null;
}
