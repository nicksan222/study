import { expect, test } from 'vite-plus/test';

import { projectIconSchema, projectInitials } from './project.entity.ts';

test('subject initials are deterministic Unicode-aware monograms', () => {
  for (const [name, initials] of [
    ['  Cell   biology ', 'CB'],
    ['Mathematics', 'MA'],
    ['History of Art', 'HA'],
    ['Économie française', 'ÉF'],
    ['日本語', '日本'],
    ['123 calculus', '1C'],
    ['😀', 'S']
  ] as const)
    expect(projectInitials(name)).toBe(initials);
});

test('subject icon variants validate their own values and a closed color palette', () => {
  for (const icon of [
    { kind: 'automatic', color: 'neutral' },
    { kind: 'monogram', value: 'BIO', color: 'green' },
    { kind: 'symbol', value: 'atom', color: 'violet' },
    { kind: 'symbol', value: 'library', color: 'amber' },
    { kind: 'symbol', value: 'pen', color: 'teal' },
    { kind: 'symbol', value: 'microphone', color: 'red' },
    { kind: 'emoji', value: '📚', color: 'blue' }
  ])
    expect(projectIconSchema.safeParse(icon).success).toBe(true);

  for (const icon of [
    'BIO',
    null,
    { kind: 'monogram', value: 'ABCD', color: 'neutral' },
    { kind: 'symbol', value: '<svg>', color: 'blue' },
    { kind: 'emoji', value: 'hello', color: 'blue' },
    { kind: 'automatic', color: 'url(evil)' }
  ])
    expect(projectIconSchema.safeParse(icon).success).toBe(false);
});
