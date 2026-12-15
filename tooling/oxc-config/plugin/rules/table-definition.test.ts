import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const schema = 'packages/server/src/core/database/schema';

test('schema files define one table named after the file beside its seeder', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'table-definition',
    {
      [`${schema}/notes/note-tags.ts`]: `export const note_tags = defineTable(meta)('note_tags', {});
export const noteTagsSeeder = defineSeeder(note_tags, { references: () => ({}) });
`,
      [`${schema}/codes/codes-kind.ts`]: `export const codes_kind = defineTable(meta)('codes_kind', {});
export const codesKindSeeder = defineReferenceData(codes_kind);
`,
      [`${schema}/notes/shared.ts`]: 'export const anchorColumns = () => ({});\n',
      [`${schema}/notes/tags.ts`]: `export const note_tags = defineTable(meta)('note_tags', {});
export const noteTagsSeeder = defineSeeder(note_tags);
`,
      [`${schema}/notes/two.ts`]: `export const one = defineTable(meta)('one', {});
export const two = defineTable(meta)('two', {});
`,
      [`${schema}/notes/empty.ts`]: 'export const value = 1;\n',
      [`${schema}/notes/helper.ts`]: `export const helper = defineTable(meta)('helper', {});
export const helperSeeder = defineSeeder(helper);
export function reference() {}
export const columns = () => ({});
`,
      [`${schema}/notes/unseeded.ts`]:
        "export const unseeded = defineTable(meta)('unseeded', {});\n",
      [`${schema}/notes/private.ts`]: `const private_ = defineTable(meta)('private', {});
export const privateSeeder = defineSeeder(private_);
`,
      [`${schema}/notes/wrong-target.ts`]: `export const wrong_target = defineTable(meta)('wrong_target', {});
export const seeder = defineSeeder(other);
`,
      [`${schema}/learning/shared.ts`]: "export const helper = defineTable(meta)('helper', {});\n",
      'packages/server/src/notes/notes.repository.ts':
        'export const notesSeeder = defineSeeder(notes);\n',
      'packages/server/test/database/table.test.ts': "defineTable(meta)('fixture', {});\n"
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => `${filename.split('/').slice(-2).join('/')}: ${message}`)
      .sort()
  ).toStrictEqual([
    'learning/shared.ts: shared.ts holds helpers for its schema directory; define tables in their own files.',
    'notes/empty.ts: A schema file defines exactly one table with defineTable.',
    'notes/empty.ts: A schema file exports only its table and its seeder; move helpers to shared.ts.',
    'notes/helper.ts: A schema file exports only its table and its seeder; move helpers to shared.ts.',
    'notes/helper.ts: A schema file exports only its table and its seeder; move helpers to shared.ts.',
    'notes/notes.repository.ts: Tables and seeders are defined in packages/server/src/core/database/schema/.',
    'notes/private.ts: Export exactly one defineSeeder(table, ...) or defineReferenceData(table) beside the table.',
    'notes/private.ts: Export the table as `export const <name> = defineTable(...)(...)`.',
    'notes/tags.ts: Name this schema file note-tags.ts after its table.',
    'notes/two.ts: A schema file defines exactly one table with defineTable.',
    'notes/two.ts: A schema file defines exactly one table with defineTable.',
    'notes/unseeded.ts: Export exactly one defineSeeder(unseeded, ...) or defineReferenceData(unseeded) beside the table.',
    'notes/wrong-target.ts: Export exactly one defineSeeder(wrong_target, ...) or defineReferenceData(wrong_target) beside the table.'
  ]);
});
