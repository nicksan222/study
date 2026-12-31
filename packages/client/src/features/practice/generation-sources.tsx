import type { ContentInput, PageVersionId, ProjectId } from '@study/server/api';
import { Button, Practice, SearchField } from '@study/ui';
import type { SetStateAction } from 'react';
import { useState } from 'react';

import { usePageBrowse } from '#client/features/pages/use-page-browse.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { MaterialInputPicker } from './material-input-picker';
import { NoteInputPicker } from './note-input-picker';
import { QuizInputPicker } from './quiz-input-picker';
import { maximumSources } from './source-selection-toggle';

/** Chooses which notes, materials and study notes of a subject something is made from. */
export function GenerationSources({
  project,
  pages,
  inputs,
  onChange,
  disabled,
  onCapturePending
}: {
  project?: ProjectId;
  pages: ReturnType<typeof useGenerationPages>['pages'];
  inputs: ContentInput[];
  onChange: (update: SetStateAction<ContentInput[]>) => void;
  disabled: boolean;
  onCapturePending: (pending: boolean) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();

  return (
    <Practice.SourceInputs>
      <Practice.SourcesHeading>
        <h3>{t('QuizChooseInputs')}</h3>
        <Practice.MutedText>
          {t('PracticeSourcesSelected', {
            count: inputs.length,
            limit: maximumSources
          })}
        </Practice.MutedText>
        <Button
          size="xs"
          variant="ghost"
          aria-label={t('PracticeClearSources')}
          disabled={disabled || inputs.length === 0}
          onClick={() => onChange([])}
        >
          {t('PracticeClear')}
        </Button>
      </Practice.SourcesHeading>
      <SearchField
        value={search}
        aria-label={t('PracticeSearchSources')}
        placeholder={t('PracticeSearchSources')}
        onChange={(event) => setSearch(event.target.value)}
      />
      {project !== undefined && (
        <>
          <NoteInputPicker
            project={project}
            query={query}
            inputs={inputs}
            onChange={onChange}
            disabled={disabled}
            onCapturePending={onCapturePending}
          />
          <MaterialInputPicker
            project={project}
            query={query}
            inputs={inputs}
            onChange={onChange}
            disabled={disabled}
          />
        </>
      )}
      <QuizInputPicker
        pages={pages}
        query={query}
        inputs={inputs}
        onChange={onChange}
        disabled={disabled}
      />
    </Practice.SourceInputs>
  );
}

/** The chosen sources of a subject, which start as every study note it has. */
export function useGenerationPages(projectId?: ProjectId) {
  const { query, navigation: pagination } = usePageBrowse(projectId);
  const pages = { ...query, pagination };
  const [selection, setSelection] = useState<{
    excluded: ReadonlySet<PageVersionId>;
    additional: ContentInput[];
  }>(() => ({ excluded: new Set(), additional: [] }));
  const available = (pages.data?.items ?? []).flatMap((page) =>
    page.headVersionId === null ? [] : [page.headVersionId]
  );
  const inputsFor = (current: typeof selection): ContentInput[] => [
    ...available
      .filter((id) => !current.excluded.has(id))
      .map((versionId) => ({ kind: 'page' as const, versionId })),
    ...current.additional
  ];
  const setInputs = (update: SetStateAction<ContentInput[]>) =>
    setSelection((current) => {
      const next = typeof update === 'function' ? update(inputsFor(current)) : update;
      const selected = new Set(
        next.flatMap((input) => (input.kind === 'page' ? [input.versionId] : []))
      );

      const excluded = new Set(current.excluded);

      for (const id of available) {
        if (selected.has(id)) excluded.delete(id);
        else excluded.add(id);
      }

      return {
        excluded,
        additional: next.filter((input) => input.kind !== 'page')
      };
    });

  return { pages, inputs: inputsFor(selection), setInputs };
}
