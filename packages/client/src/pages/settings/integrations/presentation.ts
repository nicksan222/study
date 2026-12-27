import type { StaticMessageKey } from '@study/localization';
import type { IntegrationImport, IntegrationWarning } from '@study/server/api';
import type { BrandId } from '@study/ui';

interface AppPresentation {
  brand: BrandId;
  name: StaticMessageKey;
  about: StaticMessageKey;
  steps: readonly StaticMessageKey[];
  /**
   * The import name for an app whose export files are named after the day they were made.
   * Importing again must reach the same notes, so the file name cannot stand for the source.
   */
  sourceName?: StaticMessageKey;
}

/** How each app the server can import from is introduced. */
const apps: Partial<Record<string, AppPresentation>> = {
  notion: {
    brand: 'notion',
    name: 'IntegrationNotion',
    about: 'IntegrationNotionAbout',
    steps: ['IntegrationNotionExport', 'IntegrationNotionFormat', 'IntegrationNotionChoose'],
    sourceName: 'IntegrationNotion'
  },
  obsidian: {
    brand: 'obsidian',
    name: 'IntegrationObsidian',
    about: 'IntegrationObsidianAbout',
    steps: ['IntegrationObsidianFind', 'IntegrationObsidianChoose']
  },
  evernote: {
    brand: 'evernote',
    name: 'IntegrationEvernote',
    about: 'IntegrationEvernoteAbout',
    steps: ['IntegrationEvernoteExport', 'IntegrationEvernoteFormat', 'IntegrationEvernoteChoose']
  },
  'google-keep': {
    brand: 'google-keep',
    name: 'IntegrationGoogleKeep',
    about: 'IntegrationGoogleKeepAbout',
    steps: [
      'IntegrationGoogleKeepExport',
      'IntegrationGoogleKeepFormat',
      'IntegrationGoogleKeepChoose'
    ],
    sourceName: 'IntegrationGoogleKeep'
  },
  logseq: {
    brand: 'logseq',
    name: 'IntegrationLogseq',
    about: 'IntegrationLogseqAbout',
    steps: ['IntegrationLogseqFind', 'IntegrationLogseqChoose']
  },
  markdown: {
    brand: 'markdown',
    name: 'IntegrationMarkdown',
    about: 'IntegrationMarkdownAbout',
    steps: ['IntegrationMarkdownExport', 'IntegrationMarkdownChoose']
  }
};

/** A newer server may offer an app this client has no introduction for. */
export const appPresentation = (providerId: string) => apps[providerId];

/** An export with no notes in it leaves nothing to start, so it is not offered as ready. */
export const foundNothing = (run: IntegrationImport) =>
  run.status === 'preview' && !run.items.length;

export const statusLabels = {
  preview: 'IntegrationPreview',
  running: 'IntegrationRunning',
  completed: 'IntegrationCompleted',
  cancelled: 'IntegrationCancelled',
  failed: 'IntegrationFailed',
  pending: 'IntegrationPending',
  imported: 'IntegrationImported',
  unchanged: 'IntegrationUnchanged',
  conflict: 'IntegrationConflict',
  excluded: 'IntegrationExcluded'
} as const satisfies Record<
  IntegrationImport['status'] | IntegrationImport['items'][number]['status'],
  StaticMessageKey
>;

export const warningLabels = {
  empty_note: 'IntegrationEmptyNote',
  oversized_note: 'IntegrationOversizedNote',
  missing_link: 'IntegrationMissingLink',
  ambiguous_link: 'IntegrationAmbiguousLink',
  missing_attachment: 'IntegrationMissingAttachment',
  embedded_note: 'IntegrationEmbeddedNote',
  unsupported_file: 'IntegrationUnsupportedFile'
} as const satisfies Record<IntegrationWarning['code'], StaticMessageKey>;
