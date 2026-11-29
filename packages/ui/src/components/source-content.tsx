import { NextVersionIcon, PreviousVersionIcon } from '@study/icons';
import type { ComponentProps, ReactNode } from 'react';
import { useId } from 'react';

import { Button } from './button';
import { DialogPopup } from './dialog';
import { IconButton } from './icon-button';
import { semanticPart as part } from './semantic-part';
import { SourceMarkdown } from './source-markdown';
import { WorkspaceDeskSurface as Desk } from './workspace-desk';

import './source-content.css';
import './source-extraction-summary.css';
import './source-attachment-preview.css';

/** Shared chrome for retained sources in a notebook panel or standalone reader. */
export const SourceReader = {
  Root: part('section', 'source-reader'),
  Header: part('header', 'source-reader-header'),
  Title: part('h1', 'source-reader-title'),
  Actions: part('div', 'source-reader-actions'),
  Main: part('div', 'source-reader-main'),
  Aside: part('aside', 'source-reader-aside'),
  Editor: part('div', 'source-reader-editor'),
  Views: part('div', 'source-reader-views'),
  Original: part('div', 'source-reader-original'),
  OriginalText,
  Markdown: SourceMarkdown,
  Details,
  ExtractionSummary: part('div', 'material-extraction-summary'),
  Detail,
  Pdf: part('div', 'source-reader-pdf'),
  PdfControls: part('div', 'source-reader-pdf-controls'),
  PageStepper,
  AttachmentPreview: part('section', 'source-attachment-preview'),
  AttachmentPaper: part('div', 'source-attachment-paper'),
  AttachmentNotice: part('p', 'source-attachment-notice'),
  PdfViewport,
  DetailsPopup,
  Notes: part('div', 'source-reader-notes'),
  Info: part('div', 'source-info'),
  InfoActions: part('div', 'source-info-actions'),
  InfoAction: part('button', 'source-info-action'),
  InfoSection,
  InfoRow,
  InfoStatus: part('div', 'source-info-status'),
  InfoOpen: part('button', 'source-info-open'),
  InfoFooter: part('div', 'source-info-footer'),
  TextPanel: part('div', 'source-text-panel'),
  TextFacts: part('ul', 'source-text-facts'),
  TextNote: part('p', 'source-text-note'),
  TextOmitted: part('p', 'source-text-omitted'),
  HistoryBody: part('div', 'source-history-body'),
  Versions: part('ol', 'source-history-versions'),
  Version: part(Button, 'source-history-version'),
  VersionCopy: part('span', 'source-history-version-copy'),
  VersionDate: part('time', 'source-history-version-date')
};

/** Retained content uses the same document surface as editable pages. */
export const SourceContent = Desk.Editor;

function Details({
  heading,
  notes,
  children
}: {
  heading: string;
  notes?: ReactNode;
  children: ComponentProps<'dl'>['children'];
}) {
  return (
    <section className="source-reader-details" aria-label={heading}>
      <h2>{heading}</h2>
      <dl>{children}</dl>
      {notes && <div className="source-reader-detail-notes">{notes}</div>}
    </section>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Labelled facts in a material's side card. */
function InfoSection({ heading, children }: { heading: string; children: ReactNode }) {
  const id = useId();

  return (
    <section className="source-info-section" aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      <dl>{children}</dl>
    </section>
  );
}

function InfoRow({
  icon,
  label,
  value,
  tone
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  tone?: 'ok' | 'working' | 'failed';
}) {
  return (
    <div className="source-info-row" data-tone={tone}>
      <span className="source-info-icon">{icon}</span>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function OriginalText({
  fontSize,
  code,
  children
}: Pick<ComponentProps<'pre'>, 'children'> & { fontSize: number; code: boolean }) {
  return (
    <pre className="source-reader-original-text" data-code={code || undefined} style={{ fontSize }}>
      {children}
    </pre>
  );
}

function PageStepper({
  label,
  previousLabel,
  nextLabel,
  position,
  page,
  total,
  onPageChange
}: {
  label: string;
  previousLabel: string;
  nextLabel: string;
  position: string;
  page: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <IconButton
        size="icon-sm"
        label={previousLabel}
        aria-disabled={page === 1}
        onClick={() => onPageChange(Math.max(1, page - 1))}
      >
        <PreviousVersionIcon aria-hidden="true" />
      </IconButton>
      <output>{position}</output>
      <IconButton
        size="icon-sm"
        label={nextLabel}
        aria-disabled={page === total}
        onClick={() => onPageChange(Math.min(total, page + 1))}
      >
        <NextVersionIcon aria-hidden="true" />
      </IconButton>
    </div>
  );
}

function PdfViewport(props: ComponentProps<'section'>) {
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The PDF scroll region must be reachable by keyboard.
  return <section {...props} tabIndex={0} className="source-reader-pdf-viewport" />;
}

function DetailsPopup({
  size = 'default',
  ...props
}: Omit<ComponentProps<typeof DialogPopup>, 'className'> & {
  /** Wide popups give retained document text a readable measure. */
  size?: 'default' | 'wide';
}) {
  return (
    <DialogPopup
      {...props}
      className={
        size === 'wide' ? 'source-reader-popup source-reader-popup-wide' : 'source-reader-popup'
      }
    />
  );
}
