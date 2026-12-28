import { z } from 'zod';

/** Everything code needs to know to write a short with `compose`. */
export const shortsGuideSchema = z.object({
  styles: z.array(z.string()),
  sequences: z.array(
    z.object({
      name: z.string(),
      use: z.string(),
      steps: z.array(z.object({ purpose: z.string(), scenes: z.array(z.string()) }))
    })
  ),
  scenes: z.array(
    z.object({
      scene: z.string(),
      use: z.string(),
      /** The fields beside `scene` and `say`, as JSON Schema properties. */
      fields: z.record(z.string(), z.unknown()),
      required: z.array(z.string())
    })
  ),
  skills: z.array(z.object({ name: z.string(), description: z.string(), guide: z.string() }))
});

export type ShortsGuide = z.infer<typeof shortsGuideSchema>;
