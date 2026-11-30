import { isDelimitedSource } from '@study/contracts';
import type { exactExtractionSchema, Source } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import {
  AttachmentPreview,
  attachmentReaderKind,
  ErrorState,
  Loading,
  SourceReader,
  StateMessage,
  useAttachmentPreviewUrl
} from '@study/ui';
import { Schema } from 'effect';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';

import { ContentReadError } from '../document-presentation';
import { DataAttachmentPreview } from './data-attachment-preview';
import type { ExtractionJob } from './extraction-job';
import { ExtractionFailureNotice } from './material-info';
import { OriginalDownload } from './original-download';
import { MaterialOpening, SourcePdfPreview } from './source-pdf-preview';

type PreviewKind = NonNullable<ReturnType<typeof attachmentReaderKind>> | 'data' | 'markdown';

type OriginalKind = Exclude<PreviewKind, 'data' | 'text'>;

type Extraction = typeof exactExtractionSchema.Type;

const encodeDigest = Schema.encodeSync(Schema.Uint8ArrayFromHex);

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

  const preview = previewKind(source);

  if (isFileOnlyMaterial(source, extraction)) return <FileOnlyMaterial source={source} />;

  return <MaterialView {...props} preview={preview} />;
}

/** A file Study cannot open says so and offers its original; its facts stay in the side card. */
function FileOnlyMaterial({ source }: { source: Source }) {
  const { t } = useI18n();
  const archive = source.kind === 'archive';

  return (
    <StateMessage
      tone="empty"
      art="file"
      title={t(archive ? 'MaterialNoPreviewArchiveTitle' : 'MaterialNoPreviewFileTitle')}
      body={t(archive ? 'MaterialNoPreviewArchiveBody' : 'MaterialNoPreviewFileBody')}
      actions={<OriginalDownload sourceId={source.id} variant="button" />}
    />
  );
}

/**
 * Materials show their original where Study can render it and the extracted text otherwise;
 * plain text and code read best as their extracted, anchored text.
 * Audio prefers its transcript and falls back to the player while none exists.
 */
function MaterialView({
  source,
  extraction,
  job,
  children,
  preview
}: AttachmentProps & { preview?: PreviewKind }) {
  const original =
    preview &&
    preview !== 'text' &&
    (source.kind !== 'audio' || !extraction?.document.blocks.length);

  return (
    <>
      {job && <ExtractionFailureNotice sourceId={source.id} job={job} />}
      {!original ? (
        children
      ) : preview === 'data' ? (
        <DataAttachmentPreview source={source} />
      ) : (
        <OriginalAttachment source={source} kind={preview} />
      )}
    </>
  );
}

function previewKind(source: Source): PreviewKind | undefined {
  if (source.kind === 'text' && source.mime === 'text/markdown') return 'markdown';

  if (isDelimitedSource(source)) return 'data';

  return attachmentReaderKind(source.kind);
}

function OriginalAttachment({ source, kind }: { source: Source; kind: OriginalKind }) {
  if (kind === 'pdf') return <SourcePdfPreview sourceId={source.id} name={source.name} />;

  return <OriginalFile source={source} kind={kind} />;
}

function OriginalFile({ source, kind }: { source: Source; kind: Exclude<OriginalKind, 'pdf'> }) {
  const original = rpc.sources.sourceExport.useQuery({ id: source.id });

  if (original.error)
    return <ContentReadError error={original.error} retry={() => void original.refetch()} />;

  if (!original.data) return <MaterialOpening name={source.name} />;

  const { bytes } = original.data;

  if (kind === 'markdown') return <OriginalMarkdown bytes={bytes} />;

  return (
    <OriginalMedia
      key={encodeDigest(original.data.source.sha256)}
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
  kind: Exclude<OriginalKind, 'pdf' | 'markdown'>;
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
