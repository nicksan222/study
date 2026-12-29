import { isDelimitedSource } from '@study/server/api';
import type { ExactExtraction, Source } from '@study/server/api';
import {
  AttachmentPreview,
  ErrorState,
  Loading,
  SourceReader,
  StateMessage,
  useAttachmentPreviewUrl
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { ContentReadError } from '../document-presentation';
import { CodeAttachmentPreview, isReadableCode } from './code-attachment-preview';
import { DataAttachmentPreview } from './data-attachment-preview';
import { digestHex } from './digest';
import type { ExtractionJob } from './extraction-job';
import { ExtractionFailureNotice } from './material-info';
import { OriginalDownload } from './original-download';
import { MaterialOpening, SourcePdfPreview } from './source-pdf-preview';

type MediaKind = ComponentProps<typeof AttachmentPreview>['kind'];

type OriginalKind = MediaKind | 'markdown';

type PreviewKind = OriginalKind | 'code' | 'data' | 'pdf';

type Extraction = ExactExtraction;

type AttachmentProps = {
  source: Source;

  extraction?: Extraction | null;
  job?: ExtractionJob;
  children: ReactNode;
};

export function isFileOnlyMaterial(source?: Source | null, extraction?: Extraction | null) {
  return (
    (source?.kind === 'archive' || source?.kind === 'other') && !extraction?.document.blocks.length
  );
}

export function SourceAttachmentView({
  pinned,
  inMaterials,
  ...props
}: AttachmentProps & { pinned: boolean; inMaterials: boolean }) {
  const { source, children, extraction } = props;

  if (pinned) return children;

  if (!inMaterials)
    return source.kind === 'pdf' ? <SourcePdfPreview sourceId={source.id} /> : children;

  if (isFileOnlyMaterial(source, extraction)) return <FileOnlyMaterial source={source} />;

  return <MaterialView {...props} preview={previewKind(source)} />;
}

/** A file Study cannot open says so and offers its original; its facts stay in the side card. */
function FileOnlyMaterial({ source }: { source: Source }) {
  const { t } = useI18n();
  const archive = source.kind === 'archive';

  return (
    <StateMessage
      placement="page"
      tone="info"
      art="file"
      title={t(archive ? 'MaterialNoPreviewArchiveTitle' : 'MaterialNoPreviewFileTitle')}
      body={t(archive ? 'MaterialNoPreviewArchiveBody' : 'MaterialNoPreviewFileBody')}
      actions={<OriginalDownload sourceId={source.id} variant="button" />}
    />
  );
}

/**
 * Materials show their original where Study can render it and the extracted text otherwise;
 * plain text reads best as its extracted, anchored text.
 * Audio prefers its transcript and falls back to the player while none exists.
 */
function MaterialView({
  source,
  extraction,
  job,
  children,
  preview
}: AttachmentProps & { preview?: PreviewKind }) {
  const original = preview && (source.kind !== 'audio' || !extraction?.document.blocks.length);

  return (
    <>
      {job && <ExtractionFailureNotice sourceId={source.id} job={job} />}
      {!original ? (
        children
      ) : preview === 'data' ? (
        <DataAttachmentPreview source={source} />
      ) : preview === 'code' ? (
        <CodeAttachmentPreview source={source} fallback={children} />
      ) : preview === 'pdf' ? (
        <SourcePdfPreview sourceId={source.id} name={source.name} />
      ) : (
        <OriginalFile source={source} kind={preview} />
      )}
    </>
  );
}

function previewKind(source: Source): PreviewKind | undefined {
  if (source.kind === 'text' && source.mime === 'text/markdown') return 'markdown';

  if (isDelimitedSource(source)) return 'data';

  if (isReadableCode(source)) return 'code';

  if (
    source.kind === 'pdf' ||
    source.kind === 'image' ||
    source.kind === 'video' ||
    source.kind === 'audio'
  )
    return source.kind;
}

function OriginalFile({ source, kind }: { source: Source; kind: OriginalKind }) {
  const original = useQuery(orpc.sources.sourceExport.queryOptions({ input: { id: source.id } }));

  if (original.error)
    return <ContentReadError error={original.error} retry={() => void original.refetch()} />;

  if (!original.data) return <MaterialOpening name={source.name} />;

  const { bytes } = original.data;

  if (kind === 'markdown') return <OriginalMarkdown bytes={bytes} />;

  return (
    <OriginalMedia
      key={digestHex(original.data.source.sha256)}
      kind={kind}
      source={source}
      bytes={bytes}
    />
  );
}

function OriginalMarkdown({ bytes }: { bytes: Uint8Array }) {
  const { readerFontSize } = useWorkspacePreferences();

  return <SourceReader.Markdown bytes={bytes} fontSize={readerFontSize} />;
}

function OriginalMedia({
  kind,
  source,
  bytes
}: {
  kind: MediaKind;
  source: Source;
  bytes: Uint8Array;
}) {
  const { t } = useI18n();
  const [blob] = useState(() => new Blob([new Uint8Array(bytes)], { type: source.mime }));
  const url = useAttachmentPreviewUrl(blob);

  if (!url) return <Loading label={t('LoadingStudy')} />;

  return (
    <SourceReader.Original>
      <AttachmentPreview
        kind={kind}
        src={url}
        mime={source.mime}
        label={source.name}
        fallback={<ErrorState title={t('UploadedMaterialsPreviewUnavailable')} />}
      />
    </SourceReader.Original>
  );
}
