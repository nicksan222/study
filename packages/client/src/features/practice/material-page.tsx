import { FlashcardsIcon, GraduationCapIcon } from '@study/icons';
import { materialVersionIdSchema } from '@study/server/api';
import type {
  MaterialId,
  ProjectId,
  MaterialDetailDto,
  MaterialVersionDetailDto
} from '@study/server/api';
import { Button, ErrorState, Loading, SubjectWorkspace } from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link, useLoaderData, useParams, useSearch } from '@tanstack/react-router';

import { materialId } from '#client/features/material-library/index.ts';
import { SubjectIdentity, useListedSubject } from '#client/features/subjects/index.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { preferredProject, projectSearch } from '#client/lib/navigation/search-project.ts';

import { MaterialActions } from './context-actions';
import { FlashcardReview } from './flashcard-review';
import { MaterialContextMenu } from './material-context-menu';
import { Quiz } from './quiz';
import { PracticeWorkspace } from './workspace';

type Kind = 'quiz' | 'flashcards';

const kinds = {
  quiz: {
    route: '/practice/$materialId',
    icon: <GraduationCapIcon aria-hidden="true" />,
    label: 'SidebarQuiz'
  },
  flashcards: {
    route: '/flashcards/$materialId',
    icon: <FlashcardsIcon aria-hidden="true" />,
    label: 'Flashcards'
  }
} as const;

/** The live material, or the route loader's one-off read while its live identity is pending. */
function useMaterial(kind: Kind) {
  const params = useParams({ strict: false });
  const id = materialId(params.materialId!);
  const state = useQuery(orpc.materials.get.queryOptions({ input: { id } }));
  const preview = useLoaderData({ from: kinds[kind].route });

  return { id, state, material: state.data ?? (state.isPending ? preview : undefined) };
}

function MaterialPage({ kind }: { kind: Kind }) {
  const { id, state, material } = useMaterial(kind);
  const { t } = useI18n();
  const search = useSearch({ from: '__root__' });
  const project = material && preferredProject(material.projectIds, search.project);
  const owner = useListedSubject(project);

  if (!material)
    return state.isError ? (
      <Unavailable retry={() => void state.refetch()} />
    ) : (
      <Loading label={t('LoadingPractice')} />
    );

  return (
    <PracticeWorkspace
      title={material.title}
      parentMark={owner && <SubjectIdentity name={owner.name} icon={owner.icon} />}
      icon={kinds[kind].icon}
      kind={t(kinds[kind].label)}
      parent={
        <Link to="/practice" search={projectSearch(project)}>
          {owner ? owner.name : t('Practice')}
        </Link>
      }
      actions={<MaterialActions key={String(id)} material={material} />}
    >
      <MaterialContextMenu id={id} kind={kind} title={material.title} project={project}>
        {state.data ? (
          <MaterialContent id={id} kind={kind} material={state.data} project={project} />
        ) : (
          <SubjectWorkspace.Skeleton label={t('PracticeOpening', { name: material.title })} />
        )}
      </MaterialContextMenu>
    </PracticeWorkspace>
  );
}

function MaterialContent({
  id,
  kind,
  material,
  project
}: {
  id: MaterialId;
  kind: Kind;
  material: MaterialDetailDto;
  project?: ProjectId;
}) {
  const { t } = useI18n();
  const search = useSearch({ from: '__root__' });
  const historical = useQuery(
    orpc.materials.version.queryOptions({
      input:
        search.version === undefined
          ? skipToken
          : { id: materialVersionIdSchema.parse(BigInt(search.version)) }
    })
  );
  const version = search.version ? historical.data : material.latestPublishedVersion;

  if (search.version && historical.isPending) return <Loading label={t('LoadingPractice')} />;

  if (search.version && historical.isError)
    return <Unavailable retry={() => void historical.refetch()} />;

  if (material.archived_at !== null)
    return <ErrorState title={t('PracticeArchived')} description={t('PracticeArchiveHelp')} />;

  if (!usableVersion(version, id, kind)) return <Unavailable />;

  return (
    <>
      {version.kind === 'flashcards' ? (
        <FlashcardReview key={String(version.id)} version={version} project={project} />
      ) : (
        <Quiz key={String(version.id)} version={version} projectId={project} />
      )}
    </>
  );
}

function usableVersion(
  version: MaterialVersionDetailDto | null | undefined,
  id: MaterialId,
  kind: Kind
): version is MaterialVersionDetailDto {
  return Boolean(
    version && version.material_id === id && version.kind === kind && version.status === 'published'
  );
}

function Unavailable({ retry }: { retry?: () => void }) {
  const { t } = useI18n();

  return (
    <ErrorState
      title={t('ReaderUnavailable')}
      description={t('PracticeUnavailable')}
      action={retry && <Button onClick={retry}>{t('LibraryRefresh')}</Button>}
    />
  );
}

export function QuizMaterialPage() {
  return <MaterialPage kind="quiz" />;
}

export function FlashcardsMaterialPage() {
  return <MaterialPage kind="flashcards" />;
}
