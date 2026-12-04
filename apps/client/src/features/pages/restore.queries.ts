import type { RestorePageInput, Page, PageVersion } from '@study/contracts';

import { useMutation } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

import { localFamily } from '../note-workspace/local-state';

type Input = RestorePageInput;

const attempts = localFamily((_key: string): Input | undefined => undefined);

/** Keep the same explicit idempotency key after an uncertain response. */
export function usePageRestore(page: Page, version: PageVersion, onRestored: () => void) {
  const attempt = attempts(`${page.id}:${version.id}`);

  return useMutation({
    mutationFn: async () => {
      if (page.headVersionId === null) throw new Error('Page has no current version');

      const input = attempt.get() ?? {
        pageId: page.id,
        expectedVersionId: page.headVersionId,
        restoreVersionId: version.id,
        key: crypto.randomUUID()
      };

      attempt.set(input);
      const outcome = await orpc.pages.restore.call(input);

      attempt.set(undefined);

      if (outcome.outcome === 'saved') onRestored();

      return outcome;
    }
  });
}
