/** Provider-neutral transfer shapes; providers normalize external formats into these. */
import { z } from 'zod';

export const MAX_INTEGRATION_BYTES = 32 * 1024 * 1024;

export const integrationFileSchema = z.object({
  path: z.string().min(1).max(1024),
  content: z.string().max(Math.ceil(MAX_INTEGRATION_BYTES / 3) * 4)
});

export type IntegrationFile = z.infer<typeof integrationFileSchema>;

export const integrationInputSchema = z.object({
  files: z.array(integrationFileSchema).min(1).max(10000)
});

export type IntegrationInput = z.infer<typeof integrationInputSchema>;

export const integrationWarningSchema = z.object({
  code: z.enum([
    'empty_note',
    'oversized_note',
    'missing_link',
    'ambiguous_link',
    'missing_attachment',
    'embedded_note',
    'unsupported_file'
  ]),
  path: z.string(),
  target: z.string().nullable()
});

export type IntegrationWarning = z.infer<typeof integrationWarningSchema>;

export const integrationNoteSchema = z.object({
  key: z.string(),
  title: z.string().min(1).max(200),
  /** Original Markdown, before Study's canonical source decoder runs. */
  text: z.string().min(1).max(100000),
  metadata: z.string().nullable(),
  attachments: z.array(z.string()),
  links: z.array(
    z.object({
      raw: z.string(),
      target: z.string(),
      label: z.string(),
      fragment: z.string(),
      embedded: z.boolean(),
      start: z.int(),
      end: z.int()
    })
  )
});

export type IntegrationNote = z.infer<typeof integrationNoteSchema>;

export const integrationPlanSchema = z.object({
  notes: z.array(integrationNoteSchema).max(2000),
  files: z.array(integrationFileSchema),
  warnings: z.array(integrationWarningSchema)
});

export type IntegrationPlan = z.infer<typeof integrationPlanSchema>;
