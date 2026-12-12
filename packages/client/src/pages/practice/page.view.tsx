import type { ProjectId } from '@study/server/api';

import { PracticeLanding } from '#client/features/practice/index.ts';

export function PageView({ project }: { project?: ProjectId }) {
  return <PracticeLanding project={project} />;
}
