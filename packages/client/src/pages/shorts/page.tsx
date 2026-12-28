import { useShortsAvailability, useShortsStorage } from '#client/features/shorts/index.ts';
import { useSearchProject } from '#client/lib/navigation/search-project.ts';

import { PageView } from './page.view';

export function Page() {
  const storage = useShortsStorage();
  const availability = useShortsAvailability();

  return (
    <PageView
      project={useSearchProject()}
      stored={storage.data}
      canMake={availability.data?.available ?? true}
    />
  );
}
