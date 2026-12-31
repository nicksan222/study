// The app captures the guide shows. Each one is a baseline the end-to-end suite checks on every
// change, so a picture in the guide is a picture of the app as it is. `bun run docs-shots`
// converts the baselines named here into the WebP files under `public/docs/screenshots`, and
// `bun run docs-shots --check` fails when a baseline changed after its WebP was made.

/** The viewports the end-to-end suite captures, in CSS pixels. */
export const devices = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 834, height: 1112 },
  phone: { width: 390, height: 844 }
} as const;

interface Capture {
  /** The end-to-end workflow folder under the baselines directory. */
  workflow: string;
  /** The capture's name before the device, as the harness writes it. */
  name: string;
  device: keyof typeof devices;
  /** Whether the suite also captures the light theme. Without it both themes show the dark one. */
  light: boolean;
}

const desktop = (workflow: string, name: string, light = true): Capture => ({
  workflow,
  name,
  device: 'desktop',
  light
});

export const screenshots = {
  'new-subject': desktop('board-subject-new-dialog', 'dialog-new-subject'),
  'subject-overview': desktop('board-subject-overview', 'subject-overview'),
  'onboarding-provider': desktop('board-onboarding-provider', 'onboarding'),
  note: desktop('board-notes-with-content', 'main'),
  'note-actions': desktop('board-notes-actions', 'actions'),
  dictating: desktop('board-notes-dictating', 'dictating', false),
  assistant: desktop('board-assistant-reply', 'assistant'),
  'assistant-sources': desktop('board-assistant-sources', 'assistant-sources'),
  'materials-extracting': desktop('board-materials-extracting', 'materials-extracting'),
  materials: desktop('board-materials-markdown-preview', 'materials'),
  'material-pdf': desktop('board-materials-pdf-original', 'materials-pdf'),
  'version-history': desktop('board-materials-version-history', 'dialog-version-history'),
  generate: desktop('board-practice-generate', 'generate'),
  generating: desktop('board-practice-generating', 'practice-generating'),
  practice: desktop('board-practice-quiz-overview', 'practice'),
  quiz: desktop('board-practice-quiz', 'quiz'),
  'quiz-checked': desktop('board-practice-quiz', 'quiz-checked', false),
  'quiz-results': desktop('board-practice-quiz', 'quiz-results'),
  'written-exam': desktop('board-practice-written-exam', 'written-exam'),
  flashcards: desktop('board-practice-flashcards', 'flashcards'),
  'flashcards-answer': desktop('board-practice-flashcards', 'flashcards-answer', false),
  'study-notes': desktop('board-practice-study-notes', 'study-notes'),
  'study-notes-list': desktop('board-practice-study-notes-list', 'study-notes-list'),
  search: desktop(
    'keyboard-search-expands-the-sidebar-and-recovers-from-no-matches',
    'shortcut-expanded-sidebar',
    false
  ),
  'search-result': desktop(
    'keyboard-search-expands-the-sidebar-and-recovers-from-no-matches',
    'result-opened',
    false
  ),
  activity: desktop('board-settings-activity', 'settings-activity'),
  'settings-general': desktop('board-settings-sections', 'settings-general'),
  'settings-writing': desktop('board-settings-sections', 'settings-writing', false),
  'settings-providers': desktop('board-settings-sections', 'settings-providers', false),
  shorts: desktop(
    'a-topic-becomes-a-narrated-short-that-plays-in-the-feed-and-survives-a-restart',
    'ready-to-play',
    false
  ),
  'settings-flashcards': desktop('board-settings-sections', 'settings-flashcards', false),
  'settings-data': desktop('board-settings-sections', 'settings-data'),
  'settings-updates': desktop('board-settings-sections', 'settings-updates', false)
} as const satisfies Record<string, Capture>;

export type Shot = keyof typeof screenshots;

export type Theme = 'dark' | 'light';

/** The baseline a capture comes from, relative to the baselines directory. */
export function baseline(capture: Capture, theme: Theme): string {
  const suffix = theme === 'light' ? '-light' : '';

  return `${capture.workflow}/${capture.name}-${capture.device}${suffix}.png`;
}

/** Where the converted picture is served from, relative to the site's root. */
export function published(shot: Shot, theme: Theme): string {
  const capture: Capture = screenshots[shot];

  return `/docs/screenshots/${shot}-${capture.light ? theme : 'dark'}.webp`;
}
