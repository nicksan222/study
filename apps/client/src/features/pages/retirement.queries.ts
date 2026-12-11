import type { Page } from '@study/server/api';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

export function usePageRetirement(
  page: Page,
  initialMode?: 'history' | 'deletion',
  onClosed?: () => void
) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'history' | 'deletion' | undefined>(initialMode);
  const [keepLatest, setKeepLatest] = useState('10');
  const count = Number(keepLatest);
  const validKeep = Number.isInteger(count) && count >= 1 && count <= 1000;
  const deletion = useQuery(
    orpc.pages.previewDeletion.queryOptions({
      input: mode === 'deletion' ? { id: page.id } : skipToken
    })
  );
  const history = useQuery(
    orpc.pages.previewHistory.queryOptions({
      input: mode === 'history' && validKeep ? { pageId: page.id, keepLatest: count } : skipToken
    })
  );
  const inspect = mode === 'deletion' ? deletion : history;
  const preview = inspect.isSuccess && !inspect.isFetching ? inspect.data : undefined;
  const retire = useMutation({
    mutationFn: async () => {
      if (!preview) return;

      if (mode === 'deletion') {
        await orpc.pages.delete.call({ pageId: page.id, token: preview.token });
        await navigate({
          to: '/practice/study-notes',
          search: page.projectIds[0] ? { project: String(page.projectIds[0]) } : {}
        });
      } else
        await orpc.pages.retireHistory.call({
          pageId: page.id,
          keepLatest: count,
          token: preview.token
        });

      setMode(undefined);
      onClosed?.();
    }
  });

  function open(next: 'history' | 'deletion') {
    retire.reset();
    setMode(next);
  }

  return {
    page,
    mode,
    setMode,
    keepLatest,
    setKeepLatest,
    preview,
    inspect,
    retire,
    validKeep,
    open
  };
}
