/** Draws the videos of the demo shorts whose script changed, and removes those no longer shown. */
import { loadShortRendering } from '@study/server/testing/seed';
import { Glob } from 'bun';

import { fixtureFile } from './builders/content.ts';
import { shortParts, shortVideoFile } from './builders/shorts.ts';
import type { ShortPart, ShortVideos } from './builders/shorts.ts';
import { demoShorts } from './fixtures/shorts/index.ts';
import type { ShortFixture } from './types.ts';

const { makeShortVideo } = await loadShortRendering();

const args = Bun.argv.slice(2);

const all = args.includes('--all');

const voice = args.find((arg) => arg.startsWith('--voice='))?.slice('--voice='.length);

const manifest = Bun.file(shortVideoFile('videos.json'));

const drawn: ShortVideos = (await manifest.exists()) ? await manifest.json() : {};

async function draw(fixture: ShortFixture, part: ShortPart) {
  if (!voice && !fixture.silent)
    throw new Error(`${part.name} is narrated: pass --voice=<directory of the installed voice>`);

  const { video, poster, seconds, voiced } = await makeShortVideo(
    {
      style: fixture.style,
      language: fixture.language,
      pages: part.pages,
      pictures: (fixture.pictures ?? []).map((file) => new Uint8Array(fixtureFile(file)))
    },
    fixture.silent ? undefined : voice
  );

  await Bun.write(shortVideoFile(`${part.name}.mp4`), video);
  await Bun.write(shortVideoFile(`${part.name}.jpg`), poster);
  console.info(`${part.name}: ${seconds.toFixed(1)} s, ${Math.round(video.length / 1024)} KB`);

  return { recipe: part.recipe, milliseconds: Math.round(seconds * 1000), voiced };
}

const videos: Record<string, ShortVideos[string]> = {};

for (const fixture of demoShorts)
  for (const part of shortParts(fixture).filter(({ failed }) => !failed)) {
    const current = drawn[part.name];

    videos[part.name] =
      !all && current?.recipe === part.recipe ? current : await draw(fixture, part);
  }

await Bun.write(manifest, `${JSON.stringify(videos, null, 2)}\n`);

const directory = Bun.fileURLToPath(shortVideoFile('.'));

for await (const file of new Glob('*.{mp4,jpg}').scan(directory))
  if (!(file.replace(/\.\w+$/, '') in videos)) await Bun.file(`${directory}${file}`).delete();
