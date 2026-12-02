import type { ComponentProps } from 'react';

import { ActionGroup } from './action-group';
import { semanticPart } from './semantic-part';

import './material-library.css';

export const MaterialLibrary = {
  HistorySection: semanticPart('section', 'reader-history'),
  History: semanticPart('details', 'reader-history'),
  Notice: semanticPart('section', 'reader-notice'),
  Actions: semanticPart(ActionGroup, 'material-actions'),
  ExportActions: semanticPart(ActionGroup, 'reader-export-actions'),
  ExportStatus: semanticPart('p', 'reader-export-status'),
  Import: semanticPart('div', 'library-import'),
  Root: semanticPart('div', 'material-library'),
  Heading: semanticPart('header', 'material-heading'),
  NoticeAside: semanticPart('aside', 'reader-notice'),
  Empty: semanticPart('section', 'library-empty'),
  Rows: semanticPart('ul', 'material-rows'),
  Reader: semanticPart('div', 'material-reader'),
  ReaderToolbar: semanticPart('header', 'reader-toolbar'),
  Lifecycle: semanticPart('details', 'reader-history reader-lifecycle'),
  VersionToolbar: semanticPart('div', 'reader-version-toolbar'),
  VersionMeta: semanticPart('p', 'material-row-meta'),
  Document: semanticPart('article', 'reader-document'),
  Math: semanticPart('pre', 'reader-math'),
  Table: semanticPart('div', 'reader-table'),
  Prose,
  Search: semanticPart('section', 'library-search')
};

function Prose({
  fontSize,
  style,
  ...props
}: Omit<ComponentProps<'article'>, 'className'> & { fontSize?: number }) {
  return <article {...props} className="material-prose" style={{ ...style, fontSize }} />;
}
