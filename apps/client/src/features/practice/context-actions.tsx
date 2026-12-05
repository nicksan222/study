import { ArchiveIcon, OpenIcon, PageIcon, StartIcon, RetryIcon } from '@study/icons';
import { quizAttemptIdSchema } from '@study/server/api';
import type { ProjectId, MaterialDetailDto } from '@study/server/api';
import { ErrorState, WorkspaceCard } from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { preferredProject, projectSearch } from '#client/lib/navigation/search-project.ts';

import { AttemptsAction } from './history-dialog';
import { MaterialSources } from './material-sources';
import { useMaterialArchive } from './practice.queries';

export function MaterialActions({ material }: { material: MaterialDetailDto }) {
  const { t } = useI18n();
  const search = useSearch({ from: '__root__' });
  const project = preferredProject(material.projectIds, search.project);
  const scope = projectSearch(project);
  const version = useShownVersion(material, search);

  return (
    <>
      <WorkspaceCard.Group>
        {search.attempt && (
          <WorkspaceCard.Item
            disabled={!version}
            render={
              <Link
                to="/materials/$materialId"
                params={{ materialId: String(material.id) }}
                search={{ ...scope, version }}
              />
            }
          >
            <PageIcon aria-hidden="true" />
            <span>{t('PracticeViewMaterial')}</span>
            <OpenIcon aria-hidden="true" />
          </WorkspaceCard.Item>
        )}
        {material.kind === 'quiz' && (
          <>
            {search.attempt && (
              <WorkspaceCard.Item
                disabled={false}
                render={
                  <Link
                    to="/practice/$materialId"
                    params={{ materialId: String(material.id) }}
                    search={scope}
                  />
                }
              >
                <StartIcon aria-hidden="true" />
                <span>{t('PracticeNewQuiz')}</span>
              </WorkspaceCard.Item>
            )}
            <AttemptsAction id={material.id} />
          </>
        )}
      </WorkspaceCard.Group>
      <WorkspaceCard.Group>
        <MaterialSources version={version} materialId={material.id} />
      </WorkspaceCard.Group>
      <WorkspaceCard.Group>
        <ArchiveAction material={material} busy={false} project={project} />
      </WorkspaceCard.Group>
    </>
  );
}

/** The version a running attempt answers, otherwise the selected or latest published version. */
function useShownVersion(
  material: MaterialDetailDto,
  search: { attempt?: string; version?: string }
): string | undefined {
  const attempt = useQuery(
    orpc.learning.attempt.queryOptions({
      input:
        search.attempt === undefined
          ? skipToken
          : { attemptId: quizAttemptIdSchema.parse(BigInt(search.attempt)) }
    })
  );

  if (!search.attempt) return search.version ?? material.latestPublishedVersion?.id.toString();

  return attempt.data?.materialId === material.id ? attempt.data.versionId.toString() : undefined;
}

function ArchiveAction({
  material,
  busy,
  project
}: {
  material: MaterialDetailDto;
  busy: boolean;
  project?: ProjectId;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const archived = material.archived_at !== null;
  const mutation = useMaterialArchive(material.id, archived);

  return (
    <>
      <WorkspaceCard.Item
        disabled={mutation.isPending || busy}
        onClick={() =>
          void mutation
            .mutateAsync()
            .then(() => {
              if (!archived)
                void navigate({
                  to: '/practice',
                  search: projectSearch(project)
                });
            })
            .catch(() => {})
        }
      >
        {archived ? <RetryIcon aria-hidden="true" /> : <ArchiveIcon aria-hidden="true" />}
        <span>{t(archived ? 'PracticeRestore' : 'PracticeArchivePractice')}</span>
      </WorkspaceCard.Item>
      {mutation.isError && <ErrorState layout="inline" title={t('PracticeArchiveError')} />}
    </>
  );
}
