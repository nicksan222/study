import type { z } from 'zod';

import { shortTitleSchema } from '../entities/short.entity.ts';
import type { ShortLanguage } from '../entities/short.entity.ts';
import { scenePictures, sceneSchema } from '../scenes/support/scenes.ts';
import type { Scene } from '../scenes/support/scenes.ts';
import type { ShortScript } from '../shorts.service.types.ts';
import { placeOf, problemLines, unknownScene, valueAt, valueProblem } from './problem-text.ts';
import type { ScriptProblem } from './problem-text.ts';
import { mendScript, presetNamed } from './script-mending.ts';
import { MOST_PARTS, partsOf } from './short-parts.ts';
import { USUAL_SCENES } from './short-writing.ts';
import type { WrittenScript } from './short-writing.ts';

/** A script as it was judged: what was written, with its slips mended, and what is wrong with it. */
export interface CheckedScript {
  readonly written: WrittenScript;
  /** Every problem at once, or none when the script can be drawn. */
  readonly problems: readonly ScriptProblem[];
  /** The numbers of the scenes that can be drawn as they are. */
  readonly goodScenes: readonly number[];
  /** The script ready to draw, unless it has problems. */
  readonly script?: ShortScript;
}

interface CheckedScene {
  readonly scene?: Scene;
  readonly problems: readonly string[];
}

/** Checks written scenes against the presets they name and the pictures they can show. */
export class ScriptCheck {
  constructor(
    /** The numbers of the pictures its scenes may show. */
    private readonly pictures: readonly number[],
    private readonly language: ShortLanguage,
    private readonly mostScenes = Number.POSITIVE_INFINITY
  ) {}

  /** Mends and checks a whole script, so its writer hears about every problem at once. */
  script(unchecked: WrittenScript): CheckedScript {
    const written = mendScript(unchecked);
    const { length: count } = written.scenes;

    // The scenes of a script that has to be rewritten anyway are not worth correcting one by one.
    if (count > this.mostScenes)
      return rejected(
        written,
        `the script has ${count} scenes. Use ${USUAL_SCENES}, and never more than ${this.mostScenes}.`
      );

    const title = shortTitleSchema.safeParse(written.title);
    const checked = written.scenes.map((scene) => this.scene(scene));
    const scenes = checked.flatMap(({ scene }) => scene ?? []);
    const problems: ScriptProblem[] = [
      ...(title.error?.issues ?? []).map((issue) => ({
        text: `title: ${valueProblem(issue, written.title)}`
      })),
      ...(count ? [] : [{ text: `the script has no scenes. Write ${USUAL_SCENES} scenes.` }]),
      ...checked.flatMap((scene, index) =>
        scene.problems.map((text) => ({ scene: index + 1, text }))
      )
    ];

    if (!title.success || problems.length)
      return { written, problems, goodScenes: numbersOfGood(checked) };

    return this.inParts(written, { title: title.data, scenes });
  }

  private inParts(written: WrittenScript, script: ShortScript): CheckedScript {
    const { length } = partsOf(script, this.language);

    if (length > MOST_PARTS)
      return rejected(
        written,
        `the script is too long: it would make ${length} shorts, and at most ${MOST_PARTS} are allowed. Use fewer scenes or shorter lists.`
      );

    return {
      written,
      script,
      problems: [],
      goodScenes: script.scenes.map((_, index) => index + 1)
    };
  }

  private scene(written: unknown): CheckedScene {
    const { data: scene, error } = sceneSchema.safeParse(written);

    if (!scene) return { problems: explained(written, error) };

    const problems = this.missingPictures(scene);

    return problems.length ? { problems } : { scene, problems };
  }

  private missingPictures(scene: Scene): string[] {
    return scenePictures(scene)
      .filter((number) => !this.pictures.includes(number))
      .map((number) =>
        this.pictures.length
          ? `${scene.scene}: there is no picture ${number}; this short has ${this.pictures.join(', ')}.`
          : `${scene.scene}: there are no pictures, so choose another scene than ${scene.scene}.`
      );
  }
}

/** What to tell whoever wrote a script that cannot be drawn. */
export function neededChanges({ problems, goodScenes }: CheckedScript): string {
  const keep = goodScenes.length
    ? [`Keep these scenes exactly as they are: ${goodScenes.join(', ')}.`]
    : [];

  return [
    'The script needs changes:',
    ...problemLines(problems),
    ...keep,
    'Send the whole script again.'
  ].join('\n');
}

const rejected = (written: WrittenScript, text: string): CheckedScript => ({
  written,
  problems: [{ text }],
  goodScenes: []
});

const numbersOfGood = (scenes: readonly CheckedScene[]) =>
  scenes.flatMap(({ problems }, index) => (problems.length ? [] : [index + 1]));

function explained(written: unknown, { issues }: z.ZodError): string[] {
  const name = valueAt(written, ['scene']);
  const preset = presetNamed(name);

  if (!preset) return [unknownScene(name)];

  return issues.map(
    (issue) =>
      `${preset} ${placeOf(issue.path)}: ${valueProblem(issue, valueAt(written, issue.path))}`
  );
}
