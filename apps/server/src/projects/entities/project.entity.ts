import { z } from 'zod';

import { projectIdSchema } from '../../api/ids.ts';

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

const segments = (value: string) => Array.from(graphemes.segment(value), (part) => part.segment);

/** Accepts one to three visible letter or number graphemes without surrounding whitespace. */
function validProjectMonogram(value: string) {
  return (
    value === value.trim() &&
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*$/u.test(value) &&
    segments(value).length >= 1 &&
    segments(value).length <= 3 &&
    value.length <= 24
  );
}

export const projectIconColors = [
  'neutral',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
  'pink'
] as const;

export const projectSymbols = [
  'book',
  'atom',
  'dna',
  'microscope',
  'flask',
  'calculator',
  'sigma',
  'globe',
  'landmark',
  'languages',
  'music',
  'palette',
  'leaf',
  'heart',
  'cpu',
  'code',
  'chart',
  'compass',
  'rocket',
  'brain',
  'library',
  'notebook',
  'graduation-cap',
  'pen',
  'microphone',
  'folder',
  'sparkles'
] as const;

export const projectEmojis = [
  '📚',
  '📖',
  '✏️',
  '🎓',
  '🧠',
  '🔬',
  '🧬',
  '🧪',
  '⚛️',
  '🧮',
  '📐',
  '📊',
  '🌍',
  '🏛️',
  '🎨',
  '🎵',
  '💻',
  '🚀',
  '🌱',
  '💡',
  '⭐',
  '🎯',
  '⚖️',
  '🗺️'
] as const;

const iconColor = z.enum(projectIconColors);

export const projectIconSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('automatic'), color: iconColor }),
  z.object({
    kind: z.literal('monogram'),
    color: iconColor,
    value: z.string().refine(validProjectMonogram)
  }),
  z.object({ kind: z.literal('symbol'), color: iconColor, value: z.enum(projectSymbols) }),
  z.object({ kind: z.literal('emoji'), color: iconColor, value: z.enum(projectEmojis) })
]);

export type ProjectIcon = z.infer<typeof projectIconSchema>;

export const automaticProjectIcon = {
  kind: 'automatic',
  color: 'neutral'
} as const satisfies ProjectIcon;

/** Derives deterministic Unicode initials without persisting a copy of the subject title. */
export function projectInitials(name: string) {
  const words =
    name
      .trim()
      .normalize('NFC')
      .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
  const letters =
    words.length > 1
      ? segments(words[0]!)[0]! + segments(words.at(-1)!)[0]!
      : segments(words[0] ?? '')
          .slice(0, 2)
          .join('');

  return segments(letters.toLocaleUpperCase('en-US')).slice(0, 2).join('') || 'S';
}

export const projectSchema = z.object({
  id: projectIdSchema,
  name: z.string(),
  icon: projectIconSchema.default(automaticProjectIcon),
  examOn: z.string().nullable(),
  createdAt: z.bigint(),
  updatedAt: z.bigint()
});

export type Project = z.infer<typeof projectSchema>;
