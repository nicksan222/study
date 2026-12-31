import { z } from 'zod';

import type { Stage } from '../../drawing/support/stage.ts';
import type { ShortLanguage, ShortQuestion } from '../../entities/short.entity.ts';
import { amounts } from './amounts.ts';
import { chapter } from './chapter.ts';
import { characters } from './characters.ts';
import { comparing } from './comparing.ts';
import { pictureNumber, spokenLine } from './define-scene.ts';
import type { SceneCheck } from './define-scene.ts';
import { diagrams } from './diagrams.ts';
import { endings } from './endings.ts';
import { explaining } from './explaining.ts';
import { openers } from './openers.ts';
import { organising } from './organising.ts';
import { pictures } from './pictures.ts';
import { working } from './working.ts';

/** The presets a writer can choose. Adding one here is all it takes for writers and renderers to have it. */
export const scenePresets = {
  ...openers,
  ...characters,
  ...explaining,
  ...diagrams,
  ...organising,
  ...comparing,
  ...amounts,
  ...working,
  ...pictures,
  ...endings
};

/** Every preset Study can draw: the writers' ones and those it adds itself. */
const drawable = { ...scenePresets, chapter };

export type SceneName = keyof typeof scenePresets;

type Drawable = keyof typeof drawable;

type Fields<Name extends Drawable> = z.infer<z.ZodObject<(typeof drawable)[Name]['fields']>>;

/** One scene of a short: which preset, the line spoken over it, and what the preset shows. */
export type Scene = {
  [Name in Drawable]: { scene: Name; say: string } & Fields<Name>;
}[Drawable];

/** What is common to every preset, whatever its fields. */
interface AnyPreset {
  readonly use: string;
  readonly fields: z.ZodRawShape;
  readonly pause?: number;
  readonly list?: {
    readonly field: string;
    readonly most: number;
    readonly whole?: true;
    read(
      entry: Readonly<Record<string, unknown>>,
      language: ShortLanguage
    ): readonly (string | undefined)[];
  };
  readonly check?: SceneCheck<Readonly<Record<string, unknown>>>;
  mend?(written: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
  question?(fields: Readonly<Record<string, unknown>>): ShortQuestion;
  draw(stage: Stage, fields: Readonly<Record<string, unknown>>): void;
}

/** When a preset fits, with the rule its fields have to keep. */
export const useOf = ({ use, check }: Pick<AnyPreset, 'use' | 'check'>) =>
  check ? `${use} ${check.rule}` : use;

/** Reports the rule of a preset where its fields break it. */
const keepsRule =
  ({ check }: AnyPreset) =>
  (written: Readonly<Record<string, unknown>>, context: z.RefinementCtx): void => {
    const path = check?.breaks(written);

    if (path) context.addIssue({ code: 'custom', message: check?.rule, path });
  };

const options = Object.entries(scenePresets).map(([scene, preset]) =>
  z
    .object({ scene: z.literal(scene), say: spokenLine, ...preset.fields })
    .superRefine(keepsRule(preset))
    .describe(`Use it ${useOf(preset)}`)
);

/** Any scene a writer can choose, checked against the fields of the preset it names. */
export const sceneSchema = z.discriminatedUnion(
  'scene',
  options as [(typeof options)[number]]
) as z.ZodType<Scene, Scene>;

/** The preset a scene names, as one that accepts that scene. */
export const presetOf = (scene: Scene): AnyPreset => drawable[scene.scene];

export function drawScene(stage: Stage, scene: Scene): void {
  presetOf(scene).draw(stage, scene);
}

export const sceneQuestion = (scene: Scene): ShortQuestion | undefined =>
  presetOf(scene).question?.(scene);

/** The numbers of the pictures a scene shows: its fields that are a `pictureNumber`. */
export function scenePictures(scene: Scene): number[] {
  const { fields } = presetOf(scene);

  return Object.entries(scene).flatMap(([name, value]) =>
    fields[name] === pictureNumber && typeof value === 'number' ? [value] : []
  );
}
