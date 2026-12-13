import { z } from 'zod';

export const Language = {
  ENGLISH: 1,
  ITALIAN: 2
} as const;

export type Language = (typeof Language)[keyof typeof Language];

export const Appearance = {
  LIGHT: 1,
  DARK: 2,
  SYSTEM: 3
} as const;

export type Appearance = (typeof Appearance)[keyof typeof Appearance];

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const colors = ['amber', 'azure', 'coral', 'golden', 'indigo', 'jade', 'silver', 'violet'];

const animals = ['badger', 'falcon', 'finch', 'fox', 'lynx', 'otter', 'panda', 'robin'];

/** Human-readable suggestion only. The suffix reduces collisions without identifying the device. */
export function suggestUsername(): string {
  const values = crypto.getRandomValues(new Uint32Array(3));
  const color = colors[values[0]! % colors.length];
  const animal = animals[values[1]! % animals.length];

  return `${color}-${animal}-${values[2]!.toString(36).padStart(6, '0')}`;
}

const databaseNamePrefix = 'study-';

export const databaseNameSchema = z.templateLiteral([databaseNamePrefix, usernameSchema]);

export function databaseNameFor(username: string): z.infer<typeof databaseNameSchema> {
  return `${databaseNamePrefix}${usernameSchema.parse(username)}`;
}

export const appSettingsSchema = z.object({
  language: z.literal([1, 2]),
  appearance: z.literal([1, 2, 3]),
  zoomPercent: z.int().min(50).max(200),
  onboarded: z.boolean(),
  username: usernameSchema.optional()
});

export type AppSettings = z.infer<typeof appSettingsSchema>;
