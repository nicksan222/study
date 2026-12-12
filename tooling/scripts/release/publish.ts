/**
 * Publishes a draft release once every platform build has merged its entry into the
 * updater feed. Build jobs write `latest.json` in parallel, so a late upload can drop
 * another platform.
 *
 * Usage: `bun tooling/scripts/release/publish.ts v1.2.3`
 */
import { $ } from 'bun';

export const platforms = ['linux-x86_64', 'linux-aarch64', 'darwin-aarch64', 'windows-x86_64'];

export function missingPlatforms(feed: { platforms?: Record<string, unknown> }): string[] {
  return platforms.filter((platform) => !feed.platforms?.[platform]);
}

if (import.meta.main) {
  const tag = Bun.argv[2];

  if (!tag) throw new Error('Pass the release tag, for example v1.2.3');

  const feed = await $`gh release download ${tag} --pattern latest.json --output -`.json();
  const missing = missingPlatforms(feed);

  if (missing.length) throw new Error(`latest.json is missing ${missing.join(', ')}`);

  await $`gh release edit ${tag} --draft=false --latest`;
}
