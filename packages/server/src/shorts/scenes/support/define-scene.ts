import { z } from 'zod';

import type { Stage } from '../../drawing/support/stage.ts';
import type { ShortLanguage, ShortQuestion } from '../../entities/short.entity.ts';
import { atMost, shown } from '../../support/shown-text.shared.ts';

/** Enough for any list from the material: it is spread over as many scenes and shorts as it takes. */
const LONGEST_LIST = 200;

/**
 * How the entries of a list field reach the viewer: the narrator says them one by one, and each
 * scene shows as many as it has room for.
 */
type ListOf<Shape extends z.ZodRawShape> = {
  [Field in keyof Shape & string]: z.infer<Shape[Field]> extends readonly (infer Entry extends
    object)[]
    ? {
        readonly field: Field;
        /** How many entries one scene has room for. */
        readonly most: number;
        /** The picture only makes sense with every entry in it, so the list is never split. */
        readonly whole?: true;
        /** What is read aloud for an entry without a line of its own. Each text is one sentence. */
        read(entry: Entry, language: ShortLanguage): readonly (string | undefined)[];
      }
    : never;
}[keyof Shape & string];

/** A rule across several fields. The writer is told it up front, and again when it is broken. */
export interface SceneCheck<Fields> {
  readonly rule: string;
  /** Where the fields break the rule, or nothing when they keep it. */
  breaks(fields: Fields): (string | number)[] | undefined;
}

/**
 * One scene preset: when to choose it, the few things its writer fills in, and how it is drawn.
 *
 * Everything that differs between scenes is a member here, so a new one is an entry in the file of
 * its family. The writer's instructions, checks, splitting and drawing read it from there.
 */
interface ScenePreset<Shape extends z.ZodRawShape> {
  /** Tells the writer when this scene fits, as the end of "Use it ...". */
  readonly use: string;
  readonly fields: Shape;
  /** Seconds the scene stays after its line is spoken, for scenes that leave time to think. */
  readonly pause?: number;
  readonly list?: ListOf<Shape>;
  readonly check?: SceneCheck<z.infer<z.ZodObject<Shape>>>;
  /**
   * Puts right what its writer plainly meant, before the scene is checked: the fields to replace.
   * It gets them as they were written, and leaves alone what could mean more than one thing.
   */
  mend?(written: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
  /** What the scene asks, for one that can be asked again in the feed after the short. */
  question?(fields: z.infer<z.ZodObject<Shape>>): ShortQuestion;
  draw(stage: Stage, fields: z.infer<z.ZodObject<Shape>>): void;
}

export function defineScene<Shape extends z.ZodRawShape>(
  preset: ScenePreset<Shape>
): ScenePreset<Shape> {
  return preset;
}

const spoken = z.string().trim().min(1);

export const spokenLine = spoken
  .max(240, atMost(240))
  .describe('The line spoken over the scene: one or two short sentences, about 20 words.');

/** An entry with room for the line spoken when it appears. */
const spokenEntry = <Shape extends z.ZodRawShape>(shape: Shape, longestLine: number) =>
  z.object({
    ...shape,
    say: spoken
      .max(longestLine, atMost(longestLine))
      .optional()
      .describe(
        'What the narrator says when this appears. Left out, its text is read aloud, so write out in words any formula, symbol or text in another script.'
      )
  });

/** A list of any length, from `least` entries, that appear as the narrator reaches them. */
export const spokenList = <Shape extends z.ZodRawShape>(
  shape: Shape,
  description: string,
  least = 2
) =>
  z
    .array(spokenEntry(shape, 160))
    .min(least)
    .max(LONGEST_LIST)
    .describe(`${description} Give all of them: long lists are split over several scenes.`);

/**
 * A list that one scene has to show whole. Its lines are shorter, because the scene cannot be
 * split when they take too long to say.
 */
export const wholeList = <Shape extends z.ZodRawShape>(
  shape: Shape,
  description: string,
  least: number,
  most: number
) => z.array(spokenEntry(shape, 60)).min(least).max(most).describe(description);

export const title = shown(40, 'The heading of the scene.');

const symbolField = z
  .string()
  .trim()
  .max(40, atMost(40))
  .describe('One plain English noun for a small drawing, such as "leaf", "heart" or "gear".');

/** A drawing for a scene that also works without one. */
export const symbol = symbolField.optional();

/** A drawing for a scene that is about it. */
export const requiredSymbol = symbolField.min(1);

export const pictureNumber = z
  .number()
  .int()
  .min(1)
  .describe('Which of the numbered pictures to show, counted from 1.');
