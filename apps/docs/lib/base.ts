import { optionalEnvironment } from '@study/env';

// The path the guide is served under: `/study` on GitHub Pages, nothing on the Vercel domain.
// Next prefixes its links with it, and the pages prefix the screenshots and search index.
const configured = optionalEnvironment('STUDY_DOCS_BASE') ?? '/study';

export const base = configured.replace(/\/+$/, '');

/** Whether this build is the one at the domain root, where the site measures visits. */
export const measured = base === '';
