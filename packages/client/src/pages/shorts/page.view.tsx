import { VideoSourceIcon } from '@study/icons';
import type { ProjectId } from '@study/server/api';

import { useI18n } from '#client/lib/i18n.tsx';

import { EvidenceList, PracticeSurface, ShortsGenerationAction } from '../../features/practice';
import { fileSize, ShortsScreen, useShortsStorage } from '../../features/shorts';

/** Short study videos, one filling the page at a time. */
export function PageView({ project }: { project: ProjectId | undefined }) {
  const { t, count, number } = useI18n();
  const storage = useShortsStorage();
  const { count: shorts = 0, bytes = 0 } = storage.data ?? {};

  return (
    <PracticeSurface
      icon={<VideoSourceIcon aria-hidden="true" />}
      title={t('Shorts')}
      kind={
        shorts > 0
          ? t('ShortsSpaceUsed', { shorts: count('short', shorts), size: fileSize(bytes, number) })
          : t('Practice')
      }
      actions={<ShortsGenerationAction projectId={project} launcher="shorts" />}
    >
      <ShortsScreen
        key={String(project)}
        project={project}
        renderEvidence={(inputs) => <EvidenceList inputs={inputs} />}
        create={<ShortsGenerationAction projectId={project} launcher="shortsPage" />}
      />
    </PracticeSurface>
  );
}
