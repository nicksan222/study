import { z } from 'zod';

import { shortTitleSchema } from '../entities/short.entity.ts';
import type { ShortLanguage } from '../entities/short.entity.ts';
import { scenePictures, scenePresets, sceneSchema } from '../scenes/support/scenes.ts';
import type { Scene } from '../scenes/support/scenes.ts';
import type { ShortScript } from '../shorts.service.types.ts';
import { MOST_PARTS, partsOf } from './short-parts.ts';
import { USUAL_SCENES } from './short-writing.ts';

/** Scenes ready to draw, or what is wrong with them in words their writer can act on. */
export type CheckedScenes =
  | { readonly scenes: Scene[]; readonly problems?: undefined }
  | { readonly scenes?: undefined; readonly problems: string };

/** Checks written scenes against the presets they name and the pictures they can show. */
export class ScriptCheck {
  constructor(
    /** The numbers of the pictures its scenes may show. */
    private readonly pictures: readonly number[],
    private readonly language: ShortLanguage,
    private readonly mostScenes = Number.POSITIVE_INFINITY
  ) {}

  scenes(written: readonly unknown[]): CheckedScenes {
    const scenes: Scene[] = [];
    const problems: string[] = [];

    for (const [index, value] of written.entries()) {
      const parsed = sceneSchema.safeParse(withoutNulls(value));
      const found = parsed.success
        ? this.missingPictures(parsed.data)
        : explained(value, parsed.error);

      if (found.length) problems.push(...found.map((text) => `Scene ${index + 1}: ${text}`));
      else if (parsed.success) scenes.push(parsed.data);
    }

    return problems.length ? { problems: problems.join('\n') } : { scenes };
  }

  /** Checks a whole script, so its writer hears about every problem at once. */
  script(written: {
    title: string;
    scenes: readonly unknown[];
  }): { script: ShortScript; problems?: undefined } | { script?: undefined; problems: string } {
    const { length: count } = written.scenes;

    // The scenes of a script that has to be rewritten anyway are not worth correcting one by one.
    if (count > this.mostScenes)
      return {
        problems: `the script has ${count} scenes; use ${USUAL_SCENES}, and never more than ${this.mostScenes}`
      };

    const title = shortTitleSchema.safeParse(written.title);
    const { scenes, problems } = this.scenes(written.scenes);
    const found = [
      ...(title.success ? [] : title.error.issues.map(({ message }) => `title: ${message}`)),
      ...(written.scenes.length ? [] : ['the script has no scenes']),
      ...(problems ? [problems] : [])
    ];

    if (!title.success || !scenes || found.length) return { problems: found.join('\n') };

    const script: ShortScript = { title: title.data, scenes };
    const { length } = partsOf(script, this.language);

    if (length > MOST_PARTS)
      return {
        problems: `the script is too long: it would make ${length} shorts, and at most ${MOST_PARTS} are allowed`
      };

    return { script };
  }

  private missingPictures(scene: Scene): string[] {
    return scenePictures(scene)
      .filter((number) => !this.pictures.includes(number))
      .map((number) =>
        this.pictures.length
          ? `there is no picture ${number}; this short has ${this.pictures.join(', ')}`
          : `there are no pictures, so choose another scene than ${scene.scene}`
      );
  }
}

function explained(value: unknown, error: z.ZodError): string[] {
  const { data } = z.looseObject({ scene: z.string() }).safeParse(value);

  if (!data || !Object.hasOwn(scenePresets, data.scene))
    return [`"${data?.scene ?? ''}" is not a scene`];

  return error.issues.map(({ path, message }) => `${data.scene} ${path.join('.')}: ${message}`);
}

/** Models fill in every field, and write null for the ones they leave out. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);

  if (value === null || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => field !== null)
      .map(([name, field]) => [name, withoutNulls(field)])
  );
}
