import {
  CompletedIcon,
  DataStorageIcon,
  DateAddedIcon,
  DisclosureIcon,
  DurationIcon,
  ErrorIcon,
  HistoryIcon,
  InfoIcon,
  RetryIcon
} from '@study/icons';
import { mediaSize, secondsTaken } from '@study/localization';
import type { ExactExtraction, Source, SourceId } from '@study/server/api';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeading,
  ErrorState,
  SourceContent,
  SourceReader,
  Spinner
} from '@study/ui';
import type { ReactNode } from 'react';

import { AiSettingsButton } from '#client/lib/ai-failure.tsx';
import { ConfigurationWait } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { sourceIcons } from '#client/lib/source-icons.ts';

import { omissionLabels, RetainedDocumentPreview } from '../document-presentation';
import { extractionWaits } from './extraction-job';
import type { ExtractionJob } from './extraction-job';
import { ExtractionDetails } from './extraction-job-view';
import { OriginalDownload } from './original-download';
import { ProcessingRetry } from './processing-retry';

type Extraction = ExactExtraction;

const workingStatuses = new Set<ExtractionJob['status']>([
  'loading',
  'queued',
  'running',
  'suspended',
  'cancelling'
]);

function extractionTone(job: ExtractionJob) {
  if (job.status === 'complete') return 'ok';

  if (job.status === 'failed') return 'failed';

  return workingStatuses.has(job.status) ? 'working' : 'info';
}

function ExtractionIcon({
  tone,
  label
}: {
  tone: ReturnType<typeof extractionTone>;
  label: string;
}) {
  if (tone === 'ok') return <CompletedIcon aria-hidden="true" />;

  if (tone === 'failed') return <ErrorIcon aria-hidden="true" />;

  if (tone === 'working') return <Spinner size="xs" label={label} aria-hidden="true" />;

  return <InfoIcon aria-hidden="true" />;
}

function pagesOf(source: Source, extraction?: Extraction | null) {
  const pages = extraction?.document.meta.pageCount;

  return pages != null && pages > 0 ? { count: pages, slides: source.kind === 'slides' } : null;
}

function useFormat(source: Source, extraction?: Extraction | null) {
  const { t, count } = useI18n();
  const extension = source.name.match(/\.([a-z0-9]{1,12})$/i)?.[1]?.toUpperCase();
  const category = t(`sourceKind.${source.kind}`);
  const pages = pagesOf(source, extraction);

  if (pages) return `${category} · ${count(pages.slides ? 'slide' : 'page', pages.count)}`;

  return extension && extension !== category.toUpperCase()
    ? `${category} · ${extension}`
    : category;
}

/** Shows retained extracted text with the facts that explain what the AI reads. */
export function ExtractedTextDialog({
  source,
  extraction,
  job,
  open,
  onOpenChange
}: {
  source: Source;
  extraction?: Extraction | null;
  job: ExtractionJob;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const document = extraction?.document;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SourceReader.DetailsPopup size="xl" closeLabel={t('Close')}>
        <DialogHeading title={t('UploadedMaterialsText')} description={source.name} />
        <DialogBody>
          <ExtractedTextFacts source={source} extraction={extraction} job={job} />
          {document && extraction && (
            <SourceReader.TextPanel>
              <SourceContent>
                <RetainedDocumentPreview document={document} snapshotId={extraction.snapshotId} />
              </SourceContent>
            </SourceReader.TextPanel>
          )}
          {job.status !== 'complete' && <ExtractionDetails sourceId={source.id} job={job} />}
          {document && <ExtractedTextOmissions omissions={document.meta.omissions} />}
          <SourceReader.TextNote>{t('MaterialExtractedTextUse')}</SourceReader.TextNote>
        </DialogBody>
        <DialogFooter variant="bare">
          <Button onClick={() => onOpenChange(false)}>{t('MaterialExtractedTextDone')}</Button>
        </DialogFooter>
      </SourceReader.DetailsPopup>
    </Dialog>
  );
}

/** The page count and extraction time that date the retained text. */
function ExtractedTextFacts({
  source,
  extraction,
  job
}: {
  source: Source;
  extraction?: Extraction | null;
  job: ExtractionJob;
}) {
  const { t, count, date } = useI18n();
  const pages = pagesOf(source, extraction);
  const updated =
    job.status === 'complete' && job.updatedAtMs !== undefined
      ? new Date(job.updatedAtMs)
      : undefined;
  const extractedAt = updated && Number.isFinite(updated.getTime()) ? updated : undefined;

  if (!pages && !extractedAt) return null;

  return (
    <SourceReader.TextFacts>
      {pages && <li>{count(pages.slides ? 'slide' : 'page', pages.count)}</li>}
      {extractedAt && (
        <li>
          {t('MaterialExtractedTextAt')}{' '}
          <time dateTime={extractedAt.toISOString()}>
            {date(extractedAt.getTime() / 1000, { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        </li>
      )}
    </SourceReader.TextFacts>
  );
}

/** Names the kinds of content the extraction left out of the text. */
function ExtractedTextOmissions({
  omissions
}: {
  omissions: NonNullable<Extraction['document']>['meta']['omissions'];
}) {
  const { t, locale } = useI18n();

  if (omissions.length === 0) return null;

  const leftOut = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
    omissions.map((omission) => t(omissionLabels[omission]).toLocaleLowerCase(locale))
  );

  return (
    <SourceReader.TextOmitted>
      <InfoIcon aria-hidden="true" />
      <span>
        <strong>{t('MaterialExtractedTextLeftOut')}</strong> {leftOut}
      </span>
    </SourceReader.TextOmitted>
  );
}

/** The notice above the material explains a wait or provider failure; the row names the state. */
function extractionRowLabel(job: ExtractionJob) {
  if (job.status === 'complete') return 'MaterialExtractionReadyForAi';

  return job.waitReason || job.providerFailure ? job.sidebar : job.summary;
}

function ExtractionRow({ job, onOpenText }: { job: ExtractionJob; onOpenText: () => void }) {
  const { t } = useI18n();
  const tone = extractionTone(job);
  const label = extractionRowLabel(job);

  return (
    <SourceReader.InfoRow
      tone={tone}
      icon={<ExtractionIcon tone={tone} label={t(label)} />}
      label={t('MaterialExtractionHeading')}
      value={
        <SourceReader.InfoStatus role="status" data-material-extraction-status={job.status}>
          <SourceReader.InfoOpen
            type="button"
            aria-label={t('MaterialExtractedTextOpen')}
            onClick={onOpenText}
          >
            {t(label)}
            <DisclosureIcon aria-hidden="true" />
          </SourceReader.InfoOpen>
        </SourceReader.InfoStatus>
      }
    />
  );
}

/** The day a material was added, with the exact time in its tooltip. */
function AddedDate({ source }: { source: Source }) {
  const { date } = useI18n();

  return (
    <time
      dateTime={new Date(Number(source.createdAt) * 1000).toISOString()}
      title={date(source.createdAt)}
    >
      {date(source.createdAt, { dateStyle: 'medium' })}
    </time>
  );
}

/** A material's actions and facts, beside the reader or in the narrow details sheet. */
export function MaterialInfo({
  source,
  extraction,
  job,
  downloadRevision,
  actions,
  footer,
  onOpenHistory,
  onOpenText
}: {
  source: Source;
  extraction?: Extraction | null;
  job?: ExtractionJob;
  downloadRevision?: bigint;
  actions?: ReactNode;
  /** Actions that remove the material, kept apart from the reading actions. */
  footer?: ReactNode;
  /** Opens version history, which the owner keeps open across layouts; absent when there is none. */
  onOpenHistory?: () => void;
  /** Opens the extracted text, which stays open when the side card moves between layouts. */
  onOpenText: () => void;
}) {
  const { t, locale } = useI18n();
  const KindIcon = sourceIcons[source.kind];
  const format = useFormat(source, extraction);
  const duration = extraction?.document.meta.durationMs;

  return (
    <SourceReader.Info>
      <SourceReader.InfoActions>
        {onOpenHistory && (
          <SourceReader.InfoAction type="button" onClick={onOpenHistory}>
            <HistoryIcon aria-hidden="true" />
            {t('ReaderHistory')}
          </SourceReader.InfoAction>
        )}
        <OriginalDownload sourceId={source.id} revision={downloadRevision} variant="row" />
        {actions}
      </SourceReader.InfoActions>
      <SourceReader.InfoSection heading={t('UploadedMaterialsDetails')}>
        <SourceReader.InfoRow
          icon={<KindIcon aria-hidden="true" />}
          label={t('UploadedMaterialsFormat')}
          value={format}
        />
        <SourceReader.InfoRow
          icon={<DataStorageIcon aria-hidden="true" />}
          label={t('UploadedMaterialsSize')}
          value={mediaSize(locale, Number(source.sizeBytes))}
        />
        <SourceReader.InfoRow
          icon={<DateAddedIcon aria-hidden="true" />}
          label={t('UploadedMaterialsAdded')}
          value={<AddedDate source={source} />}
        />
        {duration != null && (
          <SourceReader.InfoRow
            icon={<DurationIcon aria-hidden="true" />}
            label={t('MaterialMediaDuration')}
            value={secondsTaken(locale, duration / 1000)}
          />
        )}
        {job && <ExtractionRow job={job} onOpenText={onOpenText} />}
      </SourceReader.InfoSection>
      {footer && <SourceReader.InfoFooter>{footer}</SourceReader.InfoFooter>}
    </SourceReader.Info>
  );
}

function FailedExtractionActions({
  sourceId,
  revision,
  settings
}: {
  sourceId: SourceId;
  revision: number;
  settings: NonNullable<ExtractionJob['providerFailure']>['settings'] | undefined;
}) {
  return (
    <>
      {settings === 'first' && <AiSettingsButton variant="default" />}
      <ProcessingRetry
        sourceId={sourceId}
        revision={revision}
        variant={settings === 'first' ? 'outline' : 'default'}
        icon={<RetryIcon aria-hidden="true" />}
      />
      {settings === 'after_retry' && <AiSettingsButton />}
    </>
  );
}

/** Paused or failed extraction is explained above the material with its way out. */
export function ExtractionNotice({ sourceId, job }: { sourceId: SourceId; job: ExtractionJob }) {
  const { t } = useI18n();

  if (job.waitReason) return <ConfigurationWait reason={job.waitReason} labels={extractionWaits} />;

  if (job.status !== 'failed') return null;

  return (
    <ErrorState
      layout="banner"
      title={t('MaterialExtractionFailedTitle')}
      description={t(job.providerFailure?.message ?? 'MaterialExtractionFailedBody')}
      action={
        job.retryRevision !== undefined && (
          <FailedExtractionActions
            sourceId={sourceId}
            revision={job.retryRevision}
            settings={job.providerFailure?.settings}
          />
        )
      }
    />
  );
}
