import { z } from 'zod';

import type { Stage } from '../../drawing/support/stage.ts';
import { chapter } from './chapter.ts';
import { characters } from './characters.ts';
import { comparing } from './comparing.ts';
import { spokenLine } from './define-scene.ts';
import { endings } from './endings.ts';
import { explaining } from './explaining.ts';
import { openers } from './openers.ts';
import { organising } from './organising.ts';
import { pictures } from './pictures.ts';

/** The presets a writer can choose, by group. Adding one here is all it takes for writers and renderers to have it. */
export const sceneGroups = {
  openers,
  characters,
  explaining,
  organising,
  comparing,
  pictures,
  endings
};

export const scenePresets = {
  ...openers,
  ...characters,
  ...explaining,
  ...organising,
  ...comparing,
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

const options = Object.entries(scenePresets).map(([scene, { use, fields }]) =>
  z.object({ scene: z.literal(scene), say: spokenLine, ...fields }).describe(`Use it ${use}`)
);

/** Any scene a writer can choose, checked against the fields of the preset it names. */
export const sceneSchema = z.discriminatedUnion(
  'scene',
  options as [(typeof options)[number]]
) as z.ZodType<Scene, Scene>;

/** What is common to every preset, whatever its fields. */
interface AnyPreset {
  readonly pause?: number;
  readonly list?: { readonly field: string; readonly most: number };
  draw(stage: Stage, fields: Readonly<Record<string, unknown>>): void;
}

/** The preset a scene names, as one that accepts that scene. */
export const presetOf = (scene: Scene): AnyPreset => drawable[scene.scene];

export function drawScene(stage: Stage, scene: Scene): void {
  presetOf(scene).draw(stage, scene);
}

/** The numbers of the pictures a scene shows. */
export function scenePictures(scene: Scene): number[] {
  if (scene.scene === 'two_pictures') return [scene.first, scene.second];

  return 'picture' in scene ? [scene.picture] : [];
}
