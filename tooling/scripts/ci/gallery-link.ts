/**
 * Links the uploaded Materials review gallery from the job summary.
 *
 * Usage: `ARTIFACT_URL=… bun tooling/scripts/ci/gallery-link.ts`
 */
/* oxlint-disable study/environment -- CI runs this before `bun install`, so @study/env is not available yet. */
import { appendCommandFile } from './actions';

export function galleryLink(url: string): string {
  return `[Download the Materials gallery](${url}). Unzip and open index.html.\n`;
}

if (import.meta.main) {
  const url = Bun.env.ARTIFACT_URL;

  if (!url) throw new Error('Set ARTIFACT_URL to the uploaded gallery artifact');

  await appendCommandFile(Bun.env.GITHUB_STEP_SUMMARY, galleryLink(url));
}
