import { z } from 'zod';

/** The orders of scenes a short can follow. */
export const sequenceNames = [
  'explain_concept',
  'bust_myth',
  'character_story',
  'compare_two',
  'step_by_step',
  'exam_drill',
  'full_list',
  'picture_tour'
] as const;

export const sequenceSchema = z.enum(sequenceNames);

export type SequenceName = z.infer<typeof sequenceSchema>;
