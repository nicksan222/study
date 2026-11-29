import { FlashcardsIcon, QuizIcon } from '@study/icons';
import { age } from '@study/localization';
import { Button, useNowMinute, ErrorState, Loading, Sidebar } from '@study/ui';
import { Link } from '@tanstack/react-router';

import { PracticeSidebarContextMenu } from '#client/features/practice/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import type { materialProgressSchema } from '@study/contracts';
import type { AppSearch } from '#client/lib/navigation/route-contract.ts';
import type { Subjects } from '#client/lib/study-client/types.ts';

import { itemLocation } from './library.locations';
import type { LibraryItem } from './library.logic';

export function LibraryListView({
  state,
  subjects,
  blocked,
  query,
  search,
  reload,
  selectedMaterial,
  progress = []
}: {
  state:
    | { status: 'pending' }
    | { status: 'error'; error?: unknown }
    | { status: 'success'; data: LibraryItem[] };
  subjects: Subjects;
  blocked: boolean;
  query: string;
  search: AppSearch;
  reload: () => void;
  selectedMaterial?: string;
  progress?: readonly (typeof materialProgressSchema.Type)[];
}) {
  const { t, locale, date, count } = useI18n();
  const now = useNowMinute();

  if (blocked) return null;

  if (state.status === 'error')
    return (
      <ErrorState
        layout="sidebar"
        title={t('ErrorStateTitle')}
        action={
          <Button variant="ghost-muted" onClick={reload}>
            {t('StudyLoadError')}
          </Button>
        }
      />
    );

  if (state.status === 'pending') return <Loading layout="sidebar" label={t('LoadingStudy')} />;

  const items = state.data.filter((item) =>
    item.value.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  );

  return (
    <Sidebar.Items aria-label={t('Practice')}>
      {items.map((item) => {
        const kind = item.value.kind;
        const { Icon, labelKey } = libraryItemPresentation(kind);
        const label = t(labelKey);
        const title = item.value.title;
        const projectId = itemProjectId(item);
        const updated = itemTimestamp(item);
        const owner = subjects.find((subject) => subject.id === projectId);
        const active = selectedMaterial === String(item.value.id);
        const summary = progress.find((entry) => entry.materialId === item.value.id);
        const meta = summary
          ? [
              count(kind === 'flashcards' ? 'card' : 'question', summary.items),
              summary.lastAttempt &&
                t('PracticeLastAttempt', {
                  correct: summary.lastAttempt.correct,
                  total: summary.lastAttempt.total
                }),
              summary.dueCards > 0 && t('PracticeDueCards', { count: summary.dueCards })
            ]
              .filter(Boolean)
              .join(' · ')
          : label;

        return (
          <PracticeSidebarContextMenu
            key={`${item.type}:${item.value.id}`}
            material={item.value}
            project={search.project}
            active={active}
          >
            <Sidebar.Item
              label={title}
              icon={<Icon aria-hidden="true" />}
              context={search.project || !owner ? label : owner.name}
              description={meta}
              timestamp={
                <time
                  dateTime={new Date(Number(updated) * 1000).toISOString()}
                  title={date(updated)}
                >
                  {age(locale, now - Number(updated))}
                </time>
              }
              aria-current={active ? 'page' : undefined}
              title={title}
              render={<Link {...itemLocation(item, search.project)} />}
            />
          </PracticeSidebarContextMenu>
        );
      })}
      {items.length === 0 && (
        <Sidebar.Message>
          {t(query.trim() ? 'SearchNoResults' : 'SidebarPracticeEmpty')}
        </Sidebar.Message>
      )}
    </Sidebar.Items>
  );
}

function libraryItemPresentation(kind: string) {
  switch (kind) {
    case 'flashcards':
      return { Icon: FlashcardsIcon, labelKey: 'Flashcards' as const };
    default:
      return { Icon: QuizIcon, labelKey: 'SidebarQuiz' as const };
  }
}

function itemProjectId(item: LibraryItem) {
  return item.value.projectIds.length === 1 ? item.value.projectIds[0] : undefined;
}

function itemTimestamp(item: LibraryItem) {
  return item.value.updated_at;
}
