import { z } from 'zod';

import type { Stage } from '../drawing/stage.ts';

/** The longest word every text box can hold at a readable size. */
export const LONGEST_WORD = 18;

/** Enough for any list from the material: it is spread over as many scenes and shorts as it takes. */
const LONGEST_LIST = 200;

/** One scene preset: when to choose it, the few things its writer fills in, and how it is drawn. */
export interface ScenePreset<Shape extends z.ZodRawShape = z.ZodRawShape> {
  /** Tells the writer when this scene fits, as the end of "Use it ...". */
  readonly use: string;
  readonly fields: Shape;
  /** Seconds the scene stays after its line is spoken, for scenes that leave time to think. */
  readonly pause?: number;
  /** The field whose entries are spoken one by one, and how many of them fit in one scene. */
  readonly list?: { readonly field: keyof Shape & string; readonly most: number };
  draw(stage: Stage, fields: z.infer<z.ZodObject<Shape>>): void;
}

export function defineScene<Shape extends z.ZodRawShape>(
  preset: ScenePreset<Shape>
): ScenePreset<Shape> {
  return preset;
}

/** Text shown on screen. The limit is what the scene can draw at a readable size. */
export function shown(max: number, description: string) {
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => text.split(/\s+/).every((word) => word.length <= LONGEST_WORD), {
      message: `Words on screen can have at most ${LONGEST_WORD} characters`
    })
    .describe(`${description} At most ${max} characters.`);
}

/** The line spoken over a scene. */
export const spokenLine = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .describe('The line spoken over the scene: one or two short sentences, about 20 words.');

/** A list of any length whose entries appear as the narrator reaches them. */
export const spokenList = <Shape extends z.ZodRawShape>(shape: Shape, description: string) =>
  z
    .array(
      z.object({
        ...shape,
        say: spokenLine
          .max(160)
          .optional()
          .describe('What the narrator says when this appears. Left out, its text is read aloud.')
      })
    )
    .min(2)
    .max(LONGEST_LIST)
    .describe(`${description} Give all of them: long lists are split over several scenes.`);

/** The heading above a scene. */
export const title = shown(40, 'The heading of the scene.');

/** A drawing chosen by name. */
export const symbol = z
  .string()
  .trim()
  .max(40)
  .optional()
  .describe('One plain English noun for a small drawing, such as "volcano", "heart" or "gear".');

/** The number of one of the short's pictures. */
export const pictureNumber = z
  .number()
  .int()
  .min(1)
  .describe('Which of the numbered pictures to show, counted from 1.');
