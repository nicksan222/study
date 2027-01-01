import { BackIcon } from '@study/icons';
import type { ProjectId, SourceId } from '@study/server/api';
import {
  Button,
  ErrorState,
  IconButton,
  List,
  Loading,
  NoteSources,
  RetryButton,
  SourceReader,
  StateMessage
} from '@study/ui';
import type { RichNoteQuote } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import {
  CursorWindowActions,
  useCursorRecovery,
  useCursorWindow
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { useLocalCell } from '#client/lib/local-state.ts';
import { sourceIcons } from '#client/lib/source-icons.ts';

import { openMaterial } from './note-sources.queries';
import { SourceAttachmentView } from './source-attachment-view';
import { SourcePanelContent, useSourceRecord } from './source-panel';
import { useExtractionJob, useSourceExtraction } from './source-panel.queries';

type Quote = (quote: RichNoteQuote) => void;

/** Reads the subject's materials, or all of them, beside a note and quotes from them. */
export function NoteSourcesPanel({ project, onQuote }: { project?: ProjectId; onQuote?: Quote }) {
  const cell = openMaterial(String(project ?? ''));
  const open = useLocalCell(cell);

  return (
    <NoteSources.Root>
      {open === undefined ? (
        <MaterialList project={project} onOpen={cell.set} />
      ) : (
        <MaterialReader
          key={String(open)}
          id={open}
          onQuote={onQuote}
          onBack={() => cell.set(undefined)}
        />
      )}
    </NoteSources.Root>
  );
}

/** Files belong to a subject, so a note without one offers the subjects first. */
function MaterialsEmpty({ project }: { project: ProjectId | undefined }) {
  const { t } = useI18n();

  if (project === undefined)
    return (
      <StateMessage
        tone="empty"
        art="file"
        placement="page"
        title={t('NoteSourcesEmptyAll')}
        body={t('NoteSourcesEmptyAllHint')}
        actions={
          <Button variant="outline" render={<Link to="/projects" search={{}} />}>
            {t('AllProjects')}
          </Button>
        }
      />
    );

  return (
    <StateMessage
      tone="empty"
      art="file"
      placement="page"
      title={t('NoteSourcesEmpty')}
      body={t('NoteSourcesEmptyHint')}
      actions={
        <Button
          variant="outline"
          render={<Link to="/uploads" search={{ project: String(project) }} />}
        >
          {t('UploadedMaterialsAdd')}
        </Button>
      }
    />
  );
}

function MaterialList({
  project,
  onOpen
}: {
  project?: ProjectId;
  onOpen: (id: SourceId) => void;
}) {
  const { t } = useI18n();
  const window = useCursorWindow<SourceId>(String(project ?? ''));
  const state = useQuery(
    orpc.sources.list.queryOptions({
      input: { uploadedFor: project ?? null, limit: window.limit, before: window.cursor }
    })
  );

  useCursorRecovery(window, state.error);

  if (state.error)
    return (
      <ErrorState
        title={t('collections.readError')}
        action={<RetryButton label={t('Retry')} onClick={() => void state.refetch()} />}
      />
    );

  if (!state.data) return <Loading label={t('LoadingStudy')} />;

  if (state.data.items.length === 0 && !window.hasPrevious)
    return <MaterialsEmpty project={project} />;

  return (
    <NoteSources.List>
      <List aria-label={t('NoteSourcesTitle')} bleed={false}>
        {state.data.items.map((source) => {
          const Icon = sourceIcons[source.kind];

          return (
            <List.Row
              key={String(source.id)}
              render={<button type="button" aria-label={source.name} />}
              onClick={() => onOpen(source.id)}
            >
              <List.Icon>
                <Icon aria-hidden="true" />
              </List.Icon>
              <List.Main>
                <List.Title>{source.name}</List.Title>
              </List.Main>
            </List.Row>
          );
        })}
      </List>
      <CursorWindowActions
        {...window}
        hasMore={state.data.next != null}
        pending={state.isFetching}
        more={() => window.more(state.data.next)}
      />
    </NoteSources.List>
  );
}

function MaterialReader({
  id,
  onQuote,
  onBack
}: {
  id: SourceId;
  onQuote?: Quote;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const reader = useRef<HTMLElement>(null);
  const source = useSourceRecord(id, true);
  const extraction = useSourceExtraction(id);
  const job = useExtractionJob(id, source.data);
  const content = <SourcePanelContent source={source} extraction={extraction} />;

  return (
    <>
      <NoteSources.Header>
        <IconButton
          size="icon-sm"
          variant="ghost-muted"
          label={t('NoteSourcesBack')}
          onClick={onBack}
        >
          <BackIcon aria-hidden="true" />
        </IconButton>
        <NoteSources.Title>{source.data?.name}</NoteSources.Title>
      </NoteSources.Header>
      <SourceReader.Root ref={reader} aria-label={source.data?.name}>
        {source.data ? (
          <SourceAttachmentView
            source={source.data}
            pinned={false}
            inMaterials
            job={job}
            extraction={extraction.data}
          >
            {content}
          </SourceAttachmentView>
        ) : (
          content
        )}
      </SourceReader.Root>
      {onQuote && source.data && (
        <QuoteAction reader={reader} name={source.data.name} onQuote={onQuote} />
      )}
    </>
  );
}

type Passage = { text: string; page?: string };

function selectedPassage(reader: HTMLElement | null): Passage | undefined {
  const selection = document.getSelection();

  if (!reader || !selection || selection.isCollapsed || !selection.rangeCount) return;

  const { startContainer, endContainer } = selection.getRangeAt(0);

  if (!reader.contains(startContainer) || !reader.contains(endContainer)) return;

  const text = selection.toString().trim();

  if (!text) return;

  const page = startContainer.parentElement
    ?.closest('[data-page-number]')
    ?.getAttribute('data-page-number');

  return { text, page: page ?? undefined };
}

function QuoteAction({
  reader,
  name,
  onQuote
}: {
  reader: RefObject<HTMLElement | null>;
  name: string;
  onQuote: Quote;
}) {
  const { t } = useI18n();
  const [passage, setPassage] = useState<Passage>();
  const [quoted, setQuoted] = useState<string>();
  const added = !!quoted && (!passage || passage.text === quoted);

  useEffect(() => {
    const update = () => setPassage(selectedPassage(reader.current));

    document.addEventListener('selectionchange', update);

    return () => document.removeEventListener('selectionchange', update);
  }, [reader]);

  return (
    <NoteSources.Quote>
      <NoteSources.Hint
        aria-live={added ? 'polite' : 'off'}
        data-selected={passage && !added ? '' : undefined}
      >
        {added ? t('NoteSourcesQuoted') : (passage?.text ?? t('NoteSourcesQuoteHint'))}
      </NoteSources.Hint>
      <Button
        size="sm"
        disabled={!passage}
        // Pressing the button must not clear the passage it quotes.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!passage) return;

          const page = passage.page && t('SourceAnchorPage', { page: passage.page });

          onQuote({ text: passage.text, source: page ? `${name}, ${page}` : name });
          setQuoted(passage.text);
        }}
      >
        {t('NoteSourcesQuote')}
      </Button>
    </NoteSources.Quote>
  );
}
