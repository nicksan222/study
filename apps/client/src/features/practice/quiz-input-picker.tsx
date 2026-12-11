import { PageIcon } from '@study/icons';
import type { PageId, ContentInput, PageList, PageSummary } from '@study/server/api';
import {
  RetryButton,
  Button,
  ErrorState,
  Loading,
  Practice,
  Settings,
  useNowMinute
} from '@study/ui';
import type { Dispatch, SetStateAction } from 'react';

import type { useCursorWindow } from '#client/lib/cursor-window.tsx';
import { CursorWindowActions } from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { matchesSourceQuery, useSourceAge } from './source-row-details';

interface PageListState {
  readonly data: PageList | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly isSuccess: boolean;
  readonly isFetching: boolean;
  readonly refetch: () => unknown;
}

export function QuizInputPicker({
  pages,
  query,
  inputs,
  onChange,
  disabled
}: {
  query: string;
  pages: PageListState & { pagination: ReturnType<typeof useCursorWindow<PageId>> };
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const loaded = pages.data?.items ?? [];
  const rows = loaded.filter((page) => matchesSourceQuery(page.title, query));

  return (
    <Settings.Section title={t('SourcePage')}>
      <CursorWindowActions
        {...pages.pagination}
        more={() => pages.pagination.more(pages.data?.nextCursor)}
        hasMore={!!pages.data?.nextCursor}
        pending={pages.isFetching}
      />
      <Practice.PageChoices>
        <PageListStatus pages={pages} />
        <Settings.Group>
          {rows.map((page) => (
            <PageInput
              key={String(page.id)}
              page={page}
              inputs={inputs}
              onChange={onChange}
              disabled={disabled}
            />
          ))}
        </Settings.Group>
        {rows.length === 0 && pages.isSuccess && (
          <Settings.Feedback>
            {t(loaded.length ? 'PracticeSourcesNoMatch' : 'QuizNoProjectInputs')}
          </Settings.Feedback>
        )}
      </Practice.PageChoices>
      {pages.isSuccess && rows.length > 0 && (
        <InputSelectionActions
          rows={rows}
          inputs={inputs}
          onChange={onChange}
          disabled={disabled}
        />
      )}
    </Settings.Section>
  );
}

function PageListStatus({ pages }: { pages: PageListState }) {
  const { t } = useI18n();

  if (pages.isPending) return <Loading label={t('LoadingPractice')} layout="panel" />;

  if (!pages.isError) return null;

  return (
    <ErrorState
      layout="inline"
      title={t('QuizInputsError')}
      action={
        <RetryButton
          variant="outline"
          onClick={() => {
            void pages.refetch();
          }}
          label={t('Retry')}
        />
      }
    />
  );
}

function PageInput({
  page,
  inputs,
  onChange,
  disabled
}: {
  page: PageSummary;
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
}) {
  const age = useSourceAge(useNowMinute());
  const selected = inputs.some(
    (input) => input.kind === 'page' && input.versionId === page.headVersionId
  );

  return (
    <Settings.ToggleRow
      icon={<PageIcon />}
      title={page.title}
      description={age(page.createdAt, 'PracticeSourceGenerated', 'PracticeSourceGeneratedNow')}
      checked={selected}
      disabled={disabled || (!selected && inputs.length >= 20)}
      onCheckedChange={(checked) => {
        const versionId = page.headVersionId;

        if (!versionId) return;

        onChange((current) => {
          if (!checked)
            return current.filter(
              (input) => input.kind !== 'page' || input.versionId !== versionId
            );

          return current.length >= 20 ? current : [...current, { kind: 'page', versionId }];
        });
      }}
    />
  );
}

function InputSelectionActions({
  rows,
  inputs,
  onChange,
  disabled
}: {
  rows: readonly PageSummary[];
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
}) {
  const { t } = useI18n();

  return (
    <Practice.SetupActions>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled}
        onClick={() =>
          onChange((current) => {
            const additional = current.filter((item) => item.kind !== 'page');
            const pages = rows.flatMap((doc) =>
              doc.headVersionId ? [{ kind: 'page' as const, versionId: doc.headVersionId }] : []
            );

            return [...additional, ...pages.slice(0, 20 - additional.length)];
          })
        }
      >
        {t('SelectAll')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || inputs.length === 0}
        onClick={() => onChange([])}
      >
        {t('PracticeClearSelection')}
      </Button>
    </Practice.SetupActions>
  );
}
