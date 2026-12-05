import type { ProjectId } from '@study/server/api';

import { PracticeStudyNotes } from '#client/features/pages/index.ts';

export function PageView({ project }: { project?: ProjectId }) {
  return <PracticeStudyNotes key={String(project)} project={project} />;
}
