import { expect, it } from 'vite-plus/test';
import { z } from 'zod';

import { sceneSchema } from './scenes.ts';
import { writtenSceneSchema } from './written-scene.ts';

/** What is wrong with a scene: where, and what the writer is told about it. */
const problems = (scene: Record<string, unknown>) =>
  sceneSchema
    .safeParse({ say: 'Look at this.', ...scene })
    .error?.issues.map(({ path, message }) => [path.join('.'), message]);

const quiz = { scene: 'quick_quiz', question: 'Which one?', options: ['This', 'That'] };

const table = { scene: 'table', title: 'Metals', columns: ['Metal', 'Colour'] };

const code = { scene: 'code', title: 'Sums', lines: ['total = 0', 'print(total)'], highlight: 2 };

it.each([
  ['a quiz whose answer is not an option', { ...quiz, answer: 3 }, 'answer'],
  [
    'a quiz that offers the same answer twice',
    { ...quiz, options: ['This', 'This'], answer: 1 },
    'options'
  ],
  [
    'a table with a row that has a cell too many',
    { ...table, rows: [{ cells: ['Iron', 'Grey'] }, { cells: ['Copper', 'Red', 'Soft'] }] },
    'rows.1.cells'
  ],
  ['code that highlights a line it does not have', { ...code, highlight: 3 }, 'highlight'],
  [
    'shares of more than a whole',
    {
      scene: 'shares',
      title: 'Air',
      shares: [
        { name: 'Nitrogen', percent: 78 },
        { name: 'Oxygen', percent: 41 }
      ]
    },
    'shares'
  ]
])('refuses %s, and says where', (_name, scene, path) => {
  expect(problems(scene)).toEqual([[path, expect.stringMatching(/^[A-Z].+\.$/)]]);
});

it('accepts scenes that keep the rules of their preset', () => {
  expect(problems({ ...quiz, answer: 2 })).toBeUndefined();
  expect(problems(code)).toBeUndefined();
  expect(
    problems({ ...table, rows: [{ cells: ['Iron', 'Grey'] }, { cells: ['Copper', 'Red'] }] })
  ).toBeUndefined();
});

it('refuses a line of code that would be drawn over the next one', () => {
  expect(problems({ ...code, lines: ['a = 1\nb = 2', 'print(a)'] })).toEqual([
    ['lines.0', expect.any(String)]
  ]);
});

type JsonSchema = z.core.JSONSchema.JSONSchema;

/** The upper limits of a schema, each with the place it applies to. */
function limits(schema: JsonSchema, path: string): [string, number][] {
  const own = [schema.maxLength, schema.maxItems, schema.maximum]
    .filter((limit) => limit !== undefined && limit !== Number.MAX_SAFE_INTEGER)
    .map((limit): [string, number] => [path, limit!]);

  return [
    ...own,
    ...(schema.items ? limits(schema.items as JsonSchema, `${path}[]`) : []),
    ...Object.entries(schema.properties ?? {}).flatMap(([name, field]) =>
      limits(field as JsonSchema, `${path}.${name}`)
    )
  ];
}

/** Everything said about each place of a schema. */
function descriptions(schema: JsonSchema, path: string): [string, string][] {
  return [
    [path, schema.description ?? ''],
    ...((schema.anyOf ?? []) as JsonSchema[]).flatMap((option) => descriptions(option, path)),
    ...(schema.items ? descriptions(schema.items as JsonSchema, `${path}[]`) : []),
    ...Object.entries(schema.properties ?? {}).flatMap(([name, field]) =>
      descriptions(field as JsonSchema, `${path}.${name}`)
    )
  ];
}

it('tells the writer in words every limit its schema cannot hold', () => {
  const strict = z.toJSONSchema(sceneSchema, { io: 'input' });
  const written = z.toJSONSchema(writtenSceneSchema, { io: 'input' });
  const optionsOf = ({ oneOf, anyOf }: JsonSchema) => (oneOf ?? anyOf) as JsonSchema[];

  for (const [index, option] of optionsOf(strict).entries()) {
    const scene = (option.properties!.scene as JsonSchema).const as string;
    const told = descriptions(optionsOf(written)[index]!, scene);
    const untold = limits(option, scene).filter(
      ([place, limit]) =>
        !told.some(([at, text]) => at === place && new RegExp(`\\b${limit}\\b`).test(text))
    );

    expect(untold).toEqual([]);
  }
});
