import { z } from 'zod';

import { MaterialStudyNotesValidation } from './material-study-notes.validation.ts';

/** Derived study concepts retain original passage markers, never replacement evidence. */
export const materialStudyNotesSchema = z.object({
  notes: z
    .array(
      z.object({
        text: z.string().min(1).max(600),
        markers: z
          .array(z.int().min(1).max(4294967295))
          .min(1)
          .max(8)
          .refine(MaterialStudyNotesValidation.uniqueMarkers)
      })
    )
    .max(16)
});
