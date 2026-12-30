import { z } from 'zod';

import { sequenceSchema } from '../entities/short-sequence.entity.ts';
import { writtenSceneSchema } from '../scenes/support/written-scene.ts';

/** What a plan may ask for. A picture has a scene of its own, beside an opening and an ending. */
export const planLimits = { topics: 6, title: 200, focus: 1500, pictures: 8 };

/** How many scenes a writer should use, and the most a script may have. */
export const USUAL_SCENES = '4 to 8';

export const MOST_SCENES = 12;

export const MOST_NOTES = 24;

/**
 * A model that breaks a limit in its schema fails the whole call, after it was paid for. The
 * limits are therefore only told here, and what comes back is cut to them or corrected.
 */
const topicSchema = z.object({
  title: z
    .string()
    .describe(
      `What this short is about, as a viewer would say it. At most ${planLimits.title} characters.`
    ),
  focus: z
    .string()
    .describe(
      `The one idea to get across, with the facts from the material it rests on. At most ${planLimits.focus} characters.`
    ),
  sequence: sequenceSchema.describe('The sequence that suits the idea.'),
  pictures: z
    .array(z.number())
    .describe(`The numbers of the pictures it uses, at most ${planLimits.pictures}, or none.`)
});

/** The shorts a request is worth, one idea each. */
export const shortsPlanSchema = z.object({
  topics: z.array(topicSchema).describe(`From 1 to ${planLimits.topics} shorts.`)
});

export type ShortsPlan = z.infer<typeof shortsPlanSchema>;

export type ShortTopic = ShortsPlan['topics'][number];

/** What the writer returned. Describing a schema asks for its fallback too, without a value. */
const asWritten = (written?: { input: unknown }) => written?.input;

/**
 * A script as its writer returns it; the scenes still have to pass `ScriptCheck`. Not every
 * provider keeps to a schema, so a scene of another shape is let through for it to explain.
 */
export const writtenScriptSchema = z.object({
  title: z.string().describe('The title of the short. At most 80 characters.'),
  scenes: z
    .array(writtenSceneSchema.catch(asWritten))
    .describe(`The scenes in order: ${USUAL_SCENES}, and never more than ${MOST_SCENES}.`)
});

export type WrittenScript = z.infer<typeof writtenScriptSchema>;

export const shortNotesSchema = z.object({
  notes: z
    .array(
      z.object({
        text: z.string().describe('One idea with its facts. At most 600 characters.'),
        markers: z.array(z.number()).describe('The numbers of the passages it comes from, 1 to 8.')
      })
    )
    .describe(`At most ${MOST_NOTES} notes.`)
});

export type ShortNotes = z.infer<typeof shortNotesSchema>;

/** The writer's latest script, with all it takes to send back a better one. */
export interface EarlierVersion extends Partial<WrittenScript> {
  readonly instruction: string;
  readonly problems: readonly string[];
  /** The numbers of the scenes that can stay as they are. */
  readonly goodScenes: readonly number[];
  /** What was sent instead of a script. */
  readonly answer?: string;
}
