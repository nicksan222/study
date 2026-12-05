import type { PageVersionId, SelectionReference } from '@study/server/api';
import { Button } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { orpc } from '#client/lib/api/index.ts';

/** Opens precisely the cited retained version or source extraction, never a current head. */

export function CapturedInputLink({
  input,
  name,
  action = false
}: {
  input: SelectionReference;
  name: string;
  action?: boolean;
}) {
  return input.kind === 'source' ? (
    <InputLinkPresentation
      action={action}
      name={name}
      link={
        <Link
          to="/sources/$sourceId"
          params={{ sourceId: String(input.sourceId) }}
          search={{
            sourceRevision: String(input.revision),
            sourceSnapshot: String(input.snapshotId)
          }}
        >
          {name}
        </Link>
      }
    />
  ) : (
    <AuthoredInputLink versionId={input.versionId} name={name} action={action} />
  );
}

function AuthoredInputLink({
  versionId,
  name,
  action
}: {
  versionId: PageVersionId;
  name: string;
  action: boolean;
}) {
  const state = useQuery(orpc.pages.version.queryOptions({ input: { id: versionId } }));

  return state.data && !state.error ? (
    <InputLinkPresentation
      action={action}
      name={name}
      link={
        <Link
          to="/practice/study-notes/$pageId"
          params={{ pageId: String(state.data.pageId) }}
          search={{ pageVersion: String(versionId) }}
        >
          {name}
        </Link>
      }
    />
  ) : action ? (
    <Button size="sm" variant="outline" disabled>
      {name}
    </Button>
  ) : (
    <span>{name}</span>
  );
}

function InputLinkPresentation({
  action,
  name,
  link
}: {
  action: boolean;
  name: string;
  link: ReactElement;
}) {
  return action ? (
    <Button size="sm" variant="outline" render={link}>
      {name}
    </Button>
  ) : (
    link
  );
}
