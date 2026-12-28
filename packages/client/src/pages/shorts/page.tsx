import { useSearchProject } from '#client/lib/navigation/search-project.ts';

import { PageView } from './page.view';

export function Page() {
  return <PageView project={useSearchProject()} />;
}
