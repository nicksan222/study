import { useState } from 'react';

import { useShortsAvailability, useShortsStorage } from '#client/features/shorts/index.ts';
import { useSearchProject } from '#client/lib/navigation/search-project.ts';

export function usePage() {
  const project = useSearchProject();
  const storage = useShortsStorage();
  const availability = useShortsAvailability();
  const [creating, setCreating] = useState(false);

  return {
    project,
    stored: storage.data,
    canMake: availability.data?.available ?? true,
    creating,
    onCreatingChange: setCreating
  };
}
