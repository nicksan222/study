import { z } from 'zod';

import { shortTitleSchema } from '../entities/short.entity.ts';
import { scenePictures, scenePresets, sceneSchema } from '../scenes/support/scenes.ts';
import type { Scene } from '../scenes/support/scenes.ts';
import type { ShortScript } from '../shorts.service.types.ts';

/** Scenes ready to draw, or what is wrong with them in words their writer can act on. */
export type CheckedScenes =
  | { readonly scenes: Scene[]; readonly problems?: undefined }
  | { readonly scenes?: undefined; readonly problems: string };

/** Checks written scenes against the presets they name and the pictures they can show. */
export class ScriptCheck {
  constructor(private readonly pictures: number) {}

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
  script(written: { title: string; scenes: readonly unknown[] }) {
    const title = shortTitleSchema.safeParse(written.title);
    const { scenes, problems } = this.scenes(written.scenes);
    const found = [
      ...(title.success ? [] : title.error.issues.map(({ message }) => `title: ${message}`)),
      ...(written.scenes.length ? [] : ['the script has no scenes']),
      ...(problems ? [problems] : [])
    ];

    if (!title.success || !scenes || found.length) return { problems: found.join('\n') };

    return { script: { title: title.data, scenes } satisfies ShortScript };
  }

  private missingPictures(scene: Scene): string[] {
    return scenePictures(scene)
      .filter((number) => number > this.pictures)
      .map((number) =>
        this.pictures
          ? `there is no picture ${number}; the pictures are numbered 1 to ${this.pictures}`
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
