// Converts the end-to-end baselines the guide shows into WebP files it can serve. The baselines
// live in Git LFS, which the hosting builds cannot fetch, so the converted files are committed
// with the LFS object each came from. `--check` reads only the LFS pointers, so it runs on a
// checkout without the pictures and fails when a baseline changed after its WebP was made.

import sharp from 'sharp';

import { baseline, published, screenshots } from '../lib/screenshots.ts';
import type { Shot, Theme } from '../lib/screenshots.ts';

const root = new URL('../../../', import.meta.url);

const baselines = 'packages/client/test/e2e/baselines/linux-x64-chromium';

const output = new URL('../public', import.meta.url);

const lockFile = new URL('../screenshots.lock.json', import.meta.url);

/** The LFS object id a baseline's committed pointer names. */
async function oid(path: string): Promise<string> {
  const pointer = await Bun.$`git cat-file blob :${baselines}/${path}`
    .cwd(Bun.fileURLToPath(root))
    .quiet()
    .text();
  const match = /^oid sha256:([0-9a-f]{64})$/m.exec(pointer);

  if (!match?.[1]) throw new Error(`${baselines}/${path} is not a Git LFS pointer`);

  return match[1];
}

const wanted = (Object.keys(screenshots) as Shot[]).flatMap((shot) =>
  (screenshots[shot].light ? (['dark', 'light'] as const) : (['dark'] as const)).map(
    (theme: Theme) => ({ shot, theme, source: baseline(screenshots[shot], theme) })
  )
);

const expected = Object.fromEntries(
  await Promise.all(wanted.map(async ({ source }) => [source, await oid(source)] as const))
);

if (Bun.argv.includes('--check')) {
  const recorded: Record<string, string> = await Bun.file(lockFile).json();
  const stale = Object.keys({ ...expected, ...recorded }).filter(
    (source) => expected[source] !== recorded[source]
  );
  const missing = [];

  for (const { shot, theme } of wanted)
    if (!(await Bun.file(new URL(`.${published(shot, theme)}`, `${output.href}/`)).exists()))
      missing.push(published(shot, theme));

  if (stale.length || missing.length) {
    for (const source of stale) console.error(`changed baseline: ${source}`);

    for (const file of missing) console.error(`missing picture: public${file}`);

    console.error('Run `bun run docs-shots` after `git lfs pull` to refresh the guide pictures.');
    process.exit(1);
  }
} else {
  const directory = new URL('docs/screenshots/', `${output.href}/`);

  await Bun.$`rm -rf ${Bun.fileURLToPath(directory)}`;

  for (const { shot, theme, source } of wanted) {
    const png = Bun.file(new URL(`${baselines}/${source}`, root));
    const bytes = new Uint8Array(await png.arrayBuffer());

    if (new TextDecoder().decode(bytes.slice(0, 7)) === 'version')
      throw new Error(`${source} is an LFS pointer: run \`git lfs pull\` first`);

    await Bun.write(
      new URL(`.${published(shot, theme)}`, `${output.href}/`),
      await sharp(bytes).webp({ quality: 82, effort: 6 }).toBuffer()
    );
  }

  await Bun.write(lockFile, `${JSON.stringify(expected, null, 2)}\n`);
}
