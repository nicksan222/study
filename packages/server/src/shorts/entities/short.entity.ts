import { z } from 'zod';

import { errorKindSchema } from '#api/errors';
import { projectIdSchema, shortIdSchema } from '#api/ids';
import { contentInputSchema } from '#api/inputs';

import { shown } from '../support/shown-text.shared.ts';
import { sequenceSchema } from './short-sequence.entity.ts';
import { shortStyleSchema } from './short-style.entity.ts';

/** Fits the opening card of a later part, where a series shows its title. */
export const shortTitleSchema = shown(80, 'The title of the short.');

export const shortRequestIdSchema = z.string().min(1).max(128);

export const shortLanguageSchema = z.enum(['english', 'italian']);

export type ShortLanguage = z.infer<typeof shortLanguageSchema>;

/** What the shorts of one request are made from and look like. */
export const shortRequestShape = {
  projectId: projectIdSchema.optional(),
  topic: z.string().trim().min(1).max(4000),
  inputs: z.array(contentInputSchema).max(20),
  style: shortStyleSchema,
  sequence: sequenceSchema.optional()
};

/** A request whose shorts are still being written, or could not be. */
export const shortRequestSchema = z.object({
  ...shortRequestShape,
  id: shortRequestIdSchema,
  status: z.enum(['writing', 'failed']),
  errorKind: errorKindSchema.nullable(),
  createdAt: z.bigint()
});

export type ShortRequest = z.infer<typeof shortRequestSchema>;

/** The question a short ends on, so the feed can ask it again. `answer` counts from 1. */
const shortQuestionSchema = z.object({
  question: z.string(),
  options: z.array(z.string()),
  answer: z.int()
});

export type ShortQuestion = z.infer<typeof shortQuestionSchema>;

export const shortSchema = z.object({
  ...shortRequestShape,
  id: shortIdSchema,
  requestId: shortRequestIdSchema,
  title: z.string(),
  language: shortLanguageSchema,
  /** Position within the shorts one topic was split into. */
  part: z.int(),
  parts: z.int(),
  /** On the last short of a request, how many more were written than one request may keep. */
  leftOut: z.int(),
  /** `rendering` also while a short is drawn again; its earlier video plays until then. */
  status: z.enum(['rendering', 'ready', 'failed']),
  /** Why the latest drawing failed. A short that is `ready` went back to its earlier video. */
  errorKind: errorKindSchema.nullable(),
  /** The spoken words, in order, for readers who cannot watch or hear. */
  transcript: z.string(),
  question: shortQuestionSchema.nullable(),
  /** Null, like `bytes`, until there is a video to play. */
  durationMs: z.int().nullable(),
  bytes: z.int().nullable(),
  voiced: z.boolean(),
  /** Whether the student has watched it, in this video or an earlier one. */
  watched: z.boolean(),
  createdAt: z.bigint()
});

export type Short = z.infer<typeof shortSchema>;

export const shortsStorageSchema = z.object({ count: z.int(), bytes: z.int() });

export type ShortsStorage = z.infer<typeof shortsStorageSchema>;

/** Whether this device can make videos at all; some browsers cannot encode them. */
export const shortsAvailabilitySchema = z.object({ available: z.boolean() });

export type ShortsAvailability = z.infer<typeof shortsAvailabilitySchema>;
