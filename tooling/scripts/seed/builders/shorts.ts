import type { ErrorKind } from '@study/server/api';
import { partsOf, sceneSchema } from '@study/server/testing/seed';
import type { NewShort } from '@study/server/testing/seed';
import { CryptoHasher } from 'bun';

import type { ShortFixture } from '../types.ts';
import { fixtureFile } from './content.ts';

export type ShortPart = NewShort & {
  /** The name of its video and poster files. */
  readonly name: string;
  readonly position: number;
  readonly failed?: ErrorKind;
  /**
   * Changes with the script, style name, language, silence and pictures of its video, but not with
   * the code that draws them: after changing a scene or a style, redraw every video.
   */
  readonly recipe: string;
};

/** What is known about each drawn video, by its name. */
export type ShortVideos = Readonly<
  Record<
    string,
    { readonly recipe: string; readonly milliseconds: number; readonly voiced: boolean }
  >
>;

export const shortVideoFile = (name: string) =>
  new URL(`../fixtures/files/shorts/${name}`, import.meta.url);

/** The shorts a request turned into, split as the app splits them. */
export function shortParts(fixture: ShortFixture): ShortPart[] {
  const parts = fixture.scripts.flatMap(({ title, scenes, failed }) =>
    partsOf(
      { title, scenes: scenes.map((scene) => sceneSchema.parse(scene)) },
      fixture.language
    ).map((part) => ({ ...part, failed }))
  );

  return parts.map((part, position) => ({
    ...part,
    position,
    name: `${fixture.slug}-${position + 1}`,
    recipe: recipeOf(fixture, part)
  }));
}

function recipeOf(
  { style, language, silent = false, pictures = [] }: ShortFixture,
  part: NewShort
) {
  const hash = new CryptoHasher('sha256').update(
    JSON.stringify({ style, language, silent, pages: part.pages })
  );

  for (const picture of pictures) hash.update(fixtureFile(picture));

  return hash.digest('hex');
}

/** The committed video of a short, which has to be the one its script describes today. */
export function shortVideo({ name, recipe }: ShortPart) {
  const videos = JSON.parse(
    new TextDecoder().decode(fixtureFile(shortVideoFile('videos.json')))
  ) as ShortVideos;
  const details = videos[name];

  if (details?.recipe !== recipe)
    throw new Error(`The video of seeded short ${name} is out of date: run bun run seed:shorts`);

  return {
    ...details,
    video: fixtureFile(shortVideoFile(`${name}.mp4`)),
    poster: fixtureFile(shortVideoFile(`${name}.jpg`))
  };
}
