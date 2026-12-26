/**
 * Installs the devcontainer's emoji font on a GitHub runner. Ubuntu ships an older Noto Color
 * Emoji that draws some emoji differently, and the screenshot baselines show the devcontainer's.
 *
 * Debian deletes a package it replaces, so a missing one means the devcontainer has moved on:
 * pin the new version here and review the baselines that show emoji.
 *
 * Usage: `bun tooling/scripts/ci/install-emoji-font.ts`
 */
import { $ } from 'bun';

import { downloadPinned } from './pinned-download.ts';

const version = '2.051-0+deb13u1';

const archive = await downloadPinned({
  url: `https://deb.debian.org/debian/pool/main/f/fonts-noto-color-emoji/fonts-noto-color-emoji_${version}_all.deb`,
  sha256: '03141cd51c0e9ff8ad858fcf2d8234f8a00ae4d7a0872df43a71519359c54e8c'
});

const directory = (await $`mktemp -d`.text()).trim();

try {
  await Bun.write(`${directory}/font.deb`, archive);
  await $`sudo dpkg --install ${`${directory}/font.deb`}`;
} finally {
  await $`rm -rf ${directory}`.quiet();
}
