import { z } from 'zod';

import { sequenceSchema } from '../entities/short-sequence.entity.ts';
import { writtenSceneSchema } from '../scenes/support/written-scene.ts';

const topicSchema = z.object({
  title: z.string().min(1).max(200).describe('What this short is about, as a viewer would say it.'),
  focus: z
    .string()
    .min(1)
    .max(1500)
    .describe('The one idea to get across, with the facts from the material it rests on.'),
  sequence: sequenceSchema.describe('The sequence that suits the idea.'),
  pictures: z.array(z.number()).max(12).describe('The numbers of the pictures it uses, or none.')
});

/** The shorts a request is worth, one idea each. */
export const shortsPlanSchema = z.object({ topics: z.array(topicSchema).min(1).max(6) });

export type ShortsPlan = z.infer<typeof shortsPlanSchema>;

export type ShortTopic = ShortsPlan['topics'][number];

/** A script as its writer returns it; the scenes still have to pass `ScriptCheck`. */
export const writtenScriptSchema = z.object({
  title: z.string().describe('The title of the short. At most 80 characters.'),
  scenes: z.array(writtenSceneSchema)
});

export type WrittenScript = z.infer<typeof writtenScriptSchema>;

export const shortNotesSchema = z.object({
  notes: z
    .array(
      z.object({
        text: z.string().min(1).max(600),
        markers: z.array(z.int().min(1)).min(1).max(8)
      })
    )
    .max(24)
});

export type ShortNotes = z.infer<typeof shortNotesSchema>;
