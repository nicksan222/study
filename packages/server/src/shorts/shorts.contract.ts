import { z } from 'zod';

import { allDependencies, mutation, query } from '#api/protocol';
import { binaryBytesSchema } from '#api/wire';

import {
  composeShortInputSchema,
  createShortsInputSchema,
  redrawShortInputSchema,
  shortKeySchema,
  shortRequestKeySchema,
  shortsPageInputSchema,
  shortsPageSchema
} from './dto/shorts.dto.ts';
import {
  shortRequestSchema,
  shortsAvailabilitySchema,
  shortSchema,
  shortsStorageSchema
} from './entities/short.entity.ts';
import { shortsGuideSchema } from './entities/shorts-guide.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const fixed = { dependencies: allDependencies, refresh: 'external' } as const;

const writes = { changes: ['shorts'] } as const;

export const shortsContract = {
  /** Writes shorts about a topic, from the chosen material when there is any. */
  create: mutation(createShortsInputSchema, shortRequestKeySchema, writes),
  /** Makes a short from finished scenes. Long ones become a series. */
  compose: mutation(composeShortInputSchema, shortRequestKeySchema, writes),
  /** The styles, sequences and scenes that `compose` accepts, and how to write good shorts. */
  guide: query(z.void(), shortsGuideSchema, fixed),
  /** Newest requests first, with the parts of each in order. */
  list: query(shortsPageInputSchema, shortsPageSchema, reads),
  get: query(shortKeySchema, shortSchema, reads),
  /** Requests still being written and those that failed. */
  requests: query(z.void(), z.array(shortRequestSchema), reads),
  video: query(shortKeySchema, binaryBytesSchema, reads),
  poster: query(shortKeySchema, binaryBytesSchema, reads),
  /** Draws a short again, in another style or after a failure. */
  redraw: mutation(redrawShortInputSchema, z.void(), writes),
  retry: mutation(shortRequestKeySchema, z.void(), writes),
  markSeen: mutation(shortKeySchema, z.void(), writes),
  delete: mutation(shortKeySchema, z.boolean(), writes),
  /** Deletes a request with all its shorts, and stops it if it is still running. */
  deleteRequest: mutation(shortRequestKeySchema, z.boolean(), writes),
  storage: query(z.void(), shortsStorageSchema, reads),
  availability: query(z.void(), shortsAvailabilitySchema, fixed)
};
