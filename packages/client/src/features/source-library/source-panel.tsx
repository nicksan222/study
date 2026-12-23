import { CopyIcon, DockBesideIcon, OptionsIcon, DeleteIcon, InfoIcon } from '@study/icons';
import type { SourceId, ContentSnapshotId, Page, Document, Source } from '@study/server/api';
import {
  IconButton,
  Loading,
  SourceContent,
  SourceReader,
  StatusMessage,
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuSeparator,
  Dialog,
  DialogTrigger,
  DialogHeading
} from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { sourceIcons } from '#client/lib/source-icons.ts';
import { InTopbarActions, usePageTopbar, useTopbarActionsContainer } from '#client/lib/topbar.tsx';
import { useWideMaterialLayout } from '#client/lib/viewport.ts';

import {
  RetainedDocumentPreview,
  ContentReadError,
  DocumentOmissions
} from '../document-presentation';
import { SourceDeletion } from './deletion';
import type { ExtractionJob } from './extraction-job';
import { ExtractionSummary } from './extraction-job-view';
import { SourceHistory, SourceHistoryDialog } from './history';
import { SourceHistoryRetirement } from './history-retirement';
import { EditSourceButton } from './inline-source-editor';
import { ExtractedTextDialog, MaterialInfo } from './material-info';
import { OriginalDownload } from './original-download';
import { isFileOnlyMaterial, SourceAttachmentView } from './source-attachment-view';
import { SourceContextMenu } from './source-context-menu';
import { useSourceExtraction, useExtractionJob, useSourceCopy } from './source-panel.queries';

type Exact = { revision: bigint; snapshotId: ContentSnapshotId };

function SourceManagement({
  source,
  remove,
  retire,
  container
}: {
  source: Source | null | undefined;
  remove: () => void;
  retire: () => void;
  container?: HTMLElement | null;
}) {
  const { t } = useI18n();

  if (!source) return null;

  return (
    <SourceDeletion
      source={source}
      onDeleted={remove}
      renderTrigger={(showDelete) => (
        <SourceHistoryRetirement
          source={source}
          onRetired={retire}
          renderTrigger={(showRetire) => (
            <Menu>
              <MenuTrigger render={<IconButton size="icon-sm" label={t('MediaActions')} />}>
                <OptionsIcon aria-hidden="true" />
              </MenuTrigger>
              <MenuPopup align="end" portalProps={container ? { container } : undefined}>
                <MenuItem onClick={showRetire}>{t('SourceHistoryPrune')}</MenuItem>
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={showDelete}>
                  <DeleteIcon aria-hidden="true" />
                  {t('SourceDeleteTitle')}
                </MenuItem>
              </MenuPopup>
            </Menu>
          )}
        />
      )}
    />
  );
}

function originalRevision(
  exact: { revision: bigint } | undefined,
  current: { revision: bigint } | null | undefined,
  kind: Source['kind'] | undefined,
  inMaterials: boolean
) {
  return exact?.revision ?? (inMaterials || kind === 'pdf' ? undefined : current?.revision);
}

function SourceExtractionNotes({ document }: { document?: Document }) {
  const { t } = useI18n();

  if (!document?.meta.omissions.length) return null;

  return (
    <Dialog>
      <DialogTrigger render={<IconButton size="icon-sm" label={t('ReaderExtractionNotes')} />}>
        <InfoIcon aria-hidden="true" />
      </DialogTrigger>
      <SourceReader.DetailsPopup closeLabel={t('Close')}>
        <DialogHeading title={t('ReaderExtractionNotes')} />
        <SourceReader.Notes>
          <DocumentOmissions document={document} />
        </SourceReader.Notes>
      </SourceReader.DetailsPopup>
    </Dialog>
  );
}

function SourceToolbar({
  sourceId,
  source,
  extraction,
  copy,
  selected,
  downloadRevision,
  onSelect,
  onCopy,
  onDeleted
}: {
  sourceId: SourceId;
  source: SourceQuery;
  extraction: ReturnType<typeof useSourceExtraction>;
  copy: ReturnType<typeof useSourceCopy>;
  selected?: Exact;
  downloadRevision?: bigint;
  onSelect: (exact: Exact | undefined) => void;
  onCopy: () => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const [menuContainer, setMenuContainer] = useState<HTMLDivElement | null>(null);

  return (
    <SourceReader.Header>
      {source.data && <SourceReader.Title>{source.data.name}</SourceReader.Title>}
      <SourceReader.Actions ref={setMenuContainer}>
        <OriginalDownload sourceId={sourceId} revision={downloadRevision} />
        {extraction.data && source.data && (
          <IconButton
            size="icon-sm"
            label={t(copy.page ? 'PageEditAnotherCopy' : 'PageEditCopy')}
            disabled={copy.pending}
            onClick={onCopy}
          >
            <CopyIcon aria-hidden="true" />
          </IconButton>
        )}
        <SourceHistory sourceId={sourceId} selected={selected} onSelect={onSelect} />
        <SourceExtractionNotes document={extraction.data?.document} />
        <SourceManagement
          source={source.error ? undefined : source.data}
          container={menuContainer}
          remove={onDeleted}
          retire={() => onSelect(undefined)}
        />
      </SourceReader.Actions>
    </SourceReader.Header>
  );
}

function CopyToPagesRow({
  copy,
  onCopy
}: {
  copy: ReturnType<typeof useSourceCopy>;
  onCopy: () => void;
}) {
  const { t } = useI18n();

  return (
    <SourceReader.InfoAction type="button" disabled={copy.pending} onClick={onCopy}>
      <CopyIcon aria-hidden="true" />
      {t(copy.page ? 'PageEditAnotherCopy' : 'MaterialCopyToPages')}
    </SourceReader.InfoAction>
  );
}

/** Removes the material from the side card through the same confirmation as the top bar menu. */
function DeleteMaterialRow({ source, onDeleted }: { source: Source; onDeleted: () => void }) {
  const { t } = useI18n();

  return (
    <SourceDeletion
      source={source}
      onDeleted={onDeleted}
      renderTrigger={(show) => (
        <SourceReader.InfoAction type="button" data-variant="destructive" onClick={show}>
          <DeleteIcon aria-hidden="true" />
          {t('SourceDeleteTitle')}
        </SourceReader.InfoAction>
      )}
    />
  );
}

/** Names the open material, with its kind and icon, in the shell top bar. */
function useMaterialTopbar(data: Source | undefined) {
  const { t } = useI18n();
  const name = data?.name;
  const kind = data?.kind;
  const topbar = useMemo(() => {
    if (name === undefined || kind === undefined) return undefined;

    const Icon = sourceIcons[kind];

    return { title: name, icon: <Icon aria-hidden="true" />, kind: t(`sourceKind.${kind}`) };
  }, [name, kind, t]);

  usePageTopbar(topbar);
}

/** The material's identity and actions in the shell top bar, with its facts beside or below. */
function MaterialChrome({
  source,
  extraction,
  job,
  copy,
  selected,
  downloadRevision,
  onSelect,
  onCopy,
  onDeleted
}: {
  source: SourceQuery;
  extraction: ReturnType<typeof useSourceExtraction>;
  job?: ExtractionJob;
  copy: ReturnType<typeof useSourceCopy>;
  selected?: Exact;
  downloadRevision?: bigint;
  onSelect: (exact: Exact | undefined) => void;
  onCopy: () => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const wide = useWideMaterialLayout();
  const [textOpen, setTextOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const data = source.data;

  useMaterialTopbar(data);

  if (!data) return null;

  const info = (
    <MaterialCard
      source={data}
      managed={!source.error}
      extraction={extraction.data}
      job={job}
      copy={copy}
      selected={selected}
      downloadRevision={downloadRevision}
      onCopy={onCopy}
      onDeleted={onDeleted}
      onOpenHistory={() => setHistoryOpen(true)}
      onOpenText={() => setTextOpen(true)}
    />
  );

  return (
    <>
      <MaterialDialogs
        source={data}
        extraction={extraction.data}
        job={job}
        selected={selected}
        onSelect={onSelect}
        textOpen={textOpen}
        onTextOpenChange={setTextOpen}
        historyOpen={historyOpen}
        onHistoryOpenChange={setHistoryOpen}
      />
      <MaterialTopbarActions
        source={data}
        managed={!source.error}
        document={extraction.data?.document}
        pinned={!!selected}
        details={wide ? undefined : info}
        onDeleted={onDeleted}
        onRetired={() => onSelect(undefined)}
      />
      {wide && <SourceReader.Aside aria-label={t('MaterialSidePanel')}>{info}</SourceReader.Aside>}
    </>
  );
}

type Extraction = ReturnType<typeof useSourceExtraction>['data'];

/** The material's information card, with copy, history and deletion where they apply. */
function MaterialCard({
  source,
  managed,
  extraction,
  job,
  copy,
  selected,
  downloadRevision,
  onCopy,
  onDeleted,
  onOpenHistory,
  onOpenText
}: {
  source: Source;
  managed: boolean;
  extraction: Extraction;
  job?: ExtractionJob;
  copy: ReturnType<typeof useSourceCopy>;
  selected?: Exact;
  downloadRevision?: bigint;
  onCopy: () => void;
  onDeleted: () => void;
  onOpenHistory: () => void;
  onOpenText: () => void;
}) {
  return (
    <MaterialInfo
      source={source}
      extraction={extraction}
      job={job}
      downloadRevision={downloadRevision}
      actions={extraction && <CopyToPagesRow copy={copy} onCopy={onCopy} />}
      footer={managed && <DeleteMaterialRow source={source} onDeleted={onDeleted} />}
      onOpenHistory={hasHistory(source, extraction, selected) ? onOpenHistory : undefined}
      onOpenText={onOpenText}
    />
  );
}

/** A file Study cannot open has no versions to browse unless one is already pinned. */
function hasHistory(source: Source, extraction: Extraction, selected?: Exact) {
  return Boolean(selected) || !isFileOnlyMaterial(source, extraction);
}

/** The material's extracted text and version history dialogs. */
function MaterialDialogs({
  source,
  extraction,
  job,
  selected,
  onSelect,
  textOpen,
  onTextOpenChange,
  historyOpen,
  onHistoryOpenChange
}: {
  source: Source;
  extraction: Extraction;
  job?: ExtractionJob;
  selected?: Exact;
  onSelect: (exact: Exact | undefined) => void;
  textOpen: boolean;
  onTextOpenChange: (open: boolean) => void;
  historyOpen: boolean;
  onHistoryOpenChange: (open: boolean) => void;
}) {
  return (
    <>
      {job && (
        <ExtractedTextDialog
          source={source}
          extraction={extraction}
          job={job}
          open={textOpen}
          onOpenChange={onTextOpenChange}
        />
      )}
      <SourceHistoryDialog
        sourceId={source.id}
        selected={selected}
        onSelect={onSelect}
        open={historyOpen}
        onOpenChange={onHistoryOpenChange}
      />
    </>
  );
}

/** The material's top bar actions; a pinned version also shows its extraction notes. */
function MaterialTopbarActions({
  source,
  managed,
  document,
  pinned,
  details,
  onDeleted,
  onRetired
}: {
  source: Source;
  managed: boolean;
  document?: Document;
  pinned: boolean;
  details?: ReactNode;
  onDeleted: () => void;
  onRetired: () => void;
}) {
  const slot = useTopbarActionsContainer();

  return (
    <InTopbarActions>
      {!pinned && source.kind === 'text' && <EditSourceButton source={source} />}
      {pinned && <SourceExtractionNotes document={document} />}
      {details && <MaterialDetailsSheet>{details}</MaterialDetailsSheet>}
      <SourceManagement
        source={managed ? source : undefined}
        container={slot}
        remove={onDeleted}
        retire={onRetired}
      />
    </InTopbarActions>
  );
}

/** Narrow material layouts open the side card as a sheet from the top bar. */
function MaterialDetailsSheet({ children }: { children: ReactNode }) {
  const { t } = useI18n();

  return (
    <Dialog>
      <DialogTrigger render={<IconButton size="icon-sm" label={t('UploadedMaterialsDetails')} />}>
        <DockBesideIcon aria-hidden="true" />
      </DialogTrigger>
      <SourceReader.DetailsPopup closeLabel={t('Close')}>
        <DialogHeading title={t('UploadedMaterialsDetails')} />
        {children}
      </SourceReader.DetailsPopup>
    </Dialog>
  );
}

export function useSourceRecord(id: SourceId, enabled: boolean) {
  return useQuery(orpc.sources.get.queryOptions({ input: enabled ? { id } : skipToken }));
}

type SourceQuery = ReturnType<typeof useSourceRecord>;

export function SourcePanelContent({
  source,
  extraction
}: {
  source: SourceQuery;
  extraction: ReturnType<typeof useSourceExtraction>;
}) {
  const { t } = useI18n();

  return (
    <>
      {(source.isPending || extraction.isPending) && <Loading label={t('LoadingStudy')} />}
      {source.error && (
        <ContentReadError error={source.error} retry={() => void source.refetch()} />
      )}
      {extraction.error && (
        <ContentReadError error={extraction.error} retry={() => void extraction.refetch()} />
      )}
      {extraction.data && (
        <SourceContent>
          <RetainedDocumentPreview
            document={extraction.data.document}
            snapshotId={extraction.data.snapshotId}
          />
        </SourceContent>
      )}
    </>
  );
}

function shouldShowExtractionJob(
  extraction: ReturnType<typeof useSourceExtraction>,
  pinned: boolean,
  inMaterials: boolean
) {
  return !pinned && (inMaterials || (extraction.isSuccess && !extraction.data));
}

function SourcePanelView({
  sourceId,
  source,
  extraction,
  inMaterials,
  pinned,
  copyError,
  job,
  onCopy
}: {
  sourceId: SourceId;
  source: SourceQuery;
  extraction: ReturnType<typeof useSourceExtraction>;
  inMaterials: boolean;
  pinned: boolean;
  copyError: unknown;
  job?: ExtractionJob;
  onCopy: () => void;
}) {
  const content = <SourcePanelContent source={source} extraction={extraction} />;

  return (
    <>
      {copyError !== undefined && <ContentReadError error={copyError} retry={onCopy} />}
      {source.data ? (
        <SourceAttachmentView
          source={source.data}
          pinned={pinned}
          inMaterials={inMaterials}
          job={inMaterials ? job : undefined}
          extraction={extraction.data}
        >
          {job && !inMaterials && (
            <ExtractionSummary sourceId={sourceId} job={job} allowRetry={false} />
          )}
          {content}
        </SourceAttachmentView>
      ) : (
        content
      )}
    </>
  );
}

export function SourcePanel({
  sourceId,
  exact,
  presentation,
  project,
  onOpenPage,
  onDeleted
}: {
  sourceId: SourceId;
  exact?: { revision: bigint; snapshotId: ContentSnapshotId };
  presentation?: 'materials';
  /** The requested subject, kept in links the material's context menu copies. */
  project?: string;
  onOpenPage: (page: Page) => void;
  onDeleted?: () => void;
}) {
  const { t } = useI18n();

  const [selected, setSelected] = useState(exact);

  const [deleted, setDeleted] = useState(false);

  const source = useSourceRecord(sourceId, !deleted);

  const state = useSourceExtraction(sourceId, selected, !deleted);

  const copy = useSourceCopy(sourceId);
  const inMaterials = presentation === 'materials';
  const showJob = !deleted && shouldShowExtractionJob(state, !!selected, inMaterials);
  const job = useExtractionJob(sourceId, source.data, showJob);
  const openCopy = () => {
    if (copy.page) copy.acknowledge();

    void copy.open(state.data, onOpenPage);
  };

  if (deleted) return <StatusMessage>{t('SourceDeletedNotice')}</StatusMessage>;

  const view = (
    <SourcePanelView
      sourceId={sourceId}
      source={source}
      extraction={state}
      inMaterials={inMaterials}
      pinned={!!selected}
      copyError={copy.error}
      job={showJob ? job : undefined}
      onCopy={openCopy}
    />
  );
  const downloadRevision = originalRevision(selected, state.data, source.data?.kind, inMaterials);
  const onRemoved = () => {
    setDeleted(true);
    onDeleted?.();
  };
  const withMenu = (reader: ReactElement) => (
    <SourceContextMenu
      source={source.data}
      project={project}
      downloadRevision={downloadRevision}
      retryRevision={showJob ? job?.retryRevision : undefined}
      copyToPages={
        state.data
          ? {
              label: t(copy.page ? 'PageEditAnotherCopy' : 'MaterialCopyToPages'),
              disabled: copy.pending,
              run: openCopy
            }
          : undefined
      }
      deletable={!source.error}
      onDeleted={onRemoved}
    >
      {reader}
    </SourceContextMenu>
  );

  if (inMaterials)
    return withMenu(
      <SourceReader.Root
        data-materials-reader
        data-materials-aside
        data-source-kind={source.data?.kind}
      >
        <MaterialChrome
          source={source}
          extraction={state}
          job={showJob ? job : undefined}
          copy={copy}
          selected={selected}
          downloadRevision={downloadRevision}
          onSelect={setSelected}
          onCopy={openCopy}
          onDeleted={onRemoved}
        />
        <SourceReader.Main>{view}</SourceReader.Main>
      </SourceReader.Root>
    );

  return withMenu(
    <SourceReader.Root data-source-kind={source.data?.kind}>
      <SourceToolbar
        sourceId={sourceId}
        source={source}
        extraction={state}
        copy={copy}
        selected={selected}
        downloadRevision={downloadRevision}
        onSelect={setSelected}
        onCopy={openCopy}
        onDeleted={onRemoved}
      />
      {view}
    </SourceReader.Root>
  );
}
