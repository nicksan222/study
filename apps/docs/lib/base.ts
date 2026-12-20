import { optionalEnvironment } from '@study/env';

// The path the guide is served under: `/study` on GitHub Pages, nothing on the Vercel domain.
// Next prefixes its links with it, and the pages prefix the screenshots and search index.
const configured = optionalEnvironment('STUDY_DOCS_BASE') ?? '/study';

// Trimmed by scanning, not by a trailing-slash pattern, which backtracks on long runs of `/`.
const trimTrailingSlashes = (path: string): string => {
  let end = path.length;

  while (end > 0 && path[end - 1] === '/') end -= 1;

  return path.slice(0, end);
};

export const base = trimTrailingSlashes(configured);

/** Whether this build is the one at the domain root, where the site measures visits. */
export const measured = base === '';
