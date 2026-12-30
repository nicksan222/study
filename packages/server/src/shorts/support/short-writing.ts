import { z } from 'zod';

import { sequenceSchema } from '../entities/short-sequence.entity.ts';
import { writtenSceneSchema } from '../scenes/support/written-scene.ts';

/**
 * A model that breaks a limit in its schema fails the whole call, after it was paid for. The
 * limits are therefore only told here, and what comes back is cut to them or corrected.
 */
const topicSchema = z.object({
  title: z
    .string()
    .min(1)
    .describe('What this short is about, as a viewer would say it. At most 200 characters.'),
  focus: z
    .string()
    .min(1)
    .describe(
      'The one idea to get across, with the facts from the material it rests on. At most 1500 characters.'
    ),
  sequence: sequenceSchema.describe('The sequence that suits the idea.'),
  pictures: z
    .array(z.number())
    .describe('The numbers of the pictures it uses, at most 12, or none.')
});

/** The shorts a request is worth, one idea each. */
export const shortsPlanSchema = z.object({
  topics: z.array(topicSchema).min(1).describe('From 1 to 6 shorts.')
});

export type ShortsPlan = z.infer<typeof shortsPlanSchema>;

export type ShortTopic = ShortsPlan['topics'][number];

/** The most scenes one generated short may have. */
export const MOST_SCENES = 12;

/** A script as its writer returns it; the scenes still have to pass `ScriptCheck`. */
export const writtenScriptSchema = z.object({
  title: z.string().describe('The title of the short. At most 80 characters.'),
  scenes: z
    .array(writtenSceneSchema)
    .describe(`The scenes in order: 4 to 8, and never more than ${MOST_SCENES}.`)
});

export type WrittenScript = z.infer<typeof writtenScriptSchema>;

/** A script that cannot be drawn, with what its writer has to change. */
export interface RejectedScript extends WrittenScript {
  readonly problems: string;
}

export const shortNotesSchema = z.object({
  notes: z
    .array(
      z.object({
        text: z.string().describe('One idea with its facts. At most 600 characters.'),
        markers: z.array(z.number()).describe('The numbers of the passages it comes from, 1 to 8.')
      })
    )
    .describe('At most 24 notes.')
});

export type ShortNotes = z.infer<typeof shortNotesSchema>;
