import { sourceIdSchema, contentSnapshotIdSchema } from '@study/server/api';
import { MaterialLibrary } from '@study/ui';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';

import { routeId } from '#client/lib/navigation/route-contract.ts';
import { projectSearch, useSearchProject } from '#client/lib/navigation/search-project.ts';

import { EditableMaterial } from './inline-source-editor';
import { SourcePanel } from './source-panel';

export function SourcePage() {
  const { sourceId } = useParams({ from: '/sources/$sourceId' });
  const search = useSearch({ from: '__root__' });
  const navigate = useNavigate();
  const project = useSearchProject();
  const scope = projectSearch(project);
  const uploads = search.fromUploads === '1';
  const id = routeId(sourceIdSchema, sourceId);

  const panel = (
    <SourcePanel
      key={`${id}:${search.sourceRevision}:${search.sourceSnapshot}`}
      sourceId={id}
      presentation={uploads ? 'materials' : undefined}
      project={project?.toString()}
      exact={
        search.sourceRevision && search.sourceSnapshot
          ? {
              revision: BigInt(search.sourceRevision),
              snapshotId: routeId(contentSnapshotIdSchema, search.sourceSnapshot)
            }
          : undefined
      }
      onDeleted={() => {
        void navigate({
          to: uploads ? '/uploads' : '/notes',
          search: scope
        });
      }}
      onOpenPage={(page) => {
        void navigate({
          to: '/practice/study-notes/$pageId',
          params: { pageId: String(page.id) },
          search: scope
        });
      }}
    />
  );

  return uploads ? (
    <EditableMaterial id={id} pinned={!!search.sourceSnapshot}>
      {panel}
    </EditableMaterial>
  ) : (
    <MaterialLibrary.Reader>{panel}</MaterialLibrary.Reader>
  );
}
