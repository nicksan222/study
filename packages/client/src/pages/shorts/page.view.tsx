import { VideoSourceIcon } from '@study/icons';
import type { ProjectId } from '@study/server/api';

import {
  EvidenceList,
  PracticeSurface,
  ShortsGenerationAction
} from '#client/features/practice/index.ts';
import { fileSize, ShortsScreen } from '#client/features/shorts/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

type PageViewProps = Readonly<{
  project: ProjectId | undefined;
  /** What the shorts of all subjects take up, once known. */
  stored: Readonly<{ count: number; bytes: number }> | undefined;
  /** Whether this browser or app can make videos. */
  canMake: boolean;
  /** Whether the dialog that makes shorts covers the feed. */
  creating: boolean;
  onCreatingChange: (creating: boolean) => void;
}>;

/** Short study videos, one filling the page at a time. */
export function PageView({ project, stored, canMake, creating, onCreatingChange }: PageViewProps) {
  const { t, count, number } = useI18n();

  return (
    <PracticeSurface
      project={project}
      icon={<VideoSourceIcon aria-hidden="true" />}
      title={t('Shorts')}
      kind={
        project === undefined && stored && stored.count > 0
          ? t('ShortsSpaceUsed', {
              shorts: count('short', stored.count),
              size: fileSize(stored.bytes, number)
            })
          : t('Practice')
      }
      actions={
        canMake && (
          <ShortsGenerationAction
            projectId={project}
            launcher="shorts"
            onOpenChange={onCreatingChange}
          />
        )
      }
    >
      <ShortsScreen
        key={String(project)}
        project={project}
        renderEvidence={(inputs) => <EvidenceList inputs={inputs} />}
        create={<ShortsGenerationAction projectId={project} launcher="shortsPage" />}
        covered={creating}
      />
    </PracticeSurface>
  );
}
