import { pageIdSchema } from '@study/server/api';
import { WorkspaceDeskSurface as Desk } from '@study/ui';
import { useParams, useSearch } from '@tanstack/react-router';

import { routeId } from '#client/lib/navigation/route-contract.ts';

import { AuthoredPageReader } from './reader';

export function PageReaderPage() {
  const { pageId } = useParams({ from: '/practice/study-notes/$pageId' });
  const search = useSearch({ from: '__root__' });
  const id = routeId(pageIdSchema, pageId);

  return (
    <Desk.PageReaderPage>
      <AuthoredPageReader key={String(id)} id={id} initialVersion={search.pageVersion} />
    </Desk.PageReaderPage>
  );
}
