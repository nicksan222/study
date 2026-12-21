import { HistoryIcon, PageIcon } from '@study/icons';
import { ContextMenuItem } from '@study/ui';
import { Link, useRouter } from '@tanstack/react-router';

import { appUrl, markdownLink } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { CopySubmenu } from '../note-workspace/copy-submenu';

/** The material's own destinations, shared by the practice page and sidebar menus. */
export function PracticeMaterialMenuItems({
  materialId,
  kind,
  title,
  search,
  onAttempts
}: {
  materialId: string;
  kind: 'quiz' | 'flashcards';
  title: string;
  search: { project?: string };
  onAttempts: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const params = { materialId };
  const destination = kind === 'flashcards' ? '/flashcards/$materialId' : '/practice/$materialId';
  const link = appUrl(router.buildLocation({ to: destination, params, search }).href);

  return (
    <>
      <ContextMenuItem
        render={<Link to="/materials/$materialId" params={params} search={search} />}
      >
        <PageIcon aria-hidden="true" />
        {t('PracticeViewMaterial')}
      </ContextMenuItem>
      {kind === 'quiz' && (
        <ContextMenuItem onClick={onAttempts}>
          <HistoryIcon aria-hidden="true" />
          {t('PracticeAttempts')}
        </ContextMenuItem>
      )}
      <CopySubmenu
        choices={[
          { label: 'CopyLink', value: link },
          { label: 'CopyTitle', value: title },
          { label: 'CopyMarkdownLink', value: markdownLink(title, link) }
        ]}
      />
    </>
  );
}
