import * as schema from '../../src/core/database/schema.ts';
import { integer, text } from '../../src/core/database/schema/shared.ts';
import { isSeeder } from '../../src/core/database/seeder.ts';
import { collectSchemaRegistry, defineTable } from '../../src/core/database/table.ts';
import { test } from './database.fixture.ts';
import type { DatabaseAssert } from './database.fixture.ts';

test('schema registry discovers every declared table and all searchable entities', ({
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const registry = collectSchemaRegistry(schema);

  assert.strictEqual(
    registry.tables.length,
    Object.values(schema).filter((value) => !isSeeder(value)).length
  );
  expect(registry.entities.map(({ metadata }) => metadata.kind).sort()).toStrictEqual([
    'material',
    'message',
    'note',
    'page',
    'passage',
    'project',
    'question',
    'source'
  ]);
});

test('new entities and contributors are discovered without a separate registration list', ({
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const notes = defineTable({
    role: 'entity',
    projection: 'feature',
    kind: 'note',
    description: 'Personal notes',
    textColumns: ['body']
  })('notes', { id: integer().primaryKey(), body: text().notNull() });
  const tags = defineTable({ role: 'contributes', entity: 'note' })('note_tags', {
    note_id: integer().notNull(),
    label: text().notNull()
  });
  const registry = collectSchemaRegistry({ notes, tags });

  assert.strictEqual(registry.entities[0]?.table, notes);
  expect(registry.tables.map(({ name }) => name)).toStrictEqual(['note_tags', 'notes']);
  assert.strictEqual(registry.entities[0]?.metadata.kind, 'note');
});

test('registry rejects missing policies, duplicate entity identities and orphan contributors', ({
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const first = defineTable({
    role: 'entity',
    projection: 'feature',
    kind: 'note',
    description: 'Notes'
  })('notes', {
    id: integer()
  });
  const second = defineTable({
    role: 'entity',
    projection: 'feature',
    kind: 'note',
    description: 'Other notes'
  })('other_notes', { id: integer() });
  const orphan = defineTable({ role: 'contributes', entity: 'missing' })('tags', {
    id: integer()
  });

  assert.throws(() => collectSchemaRegistry({ first, second }), TypeError);
  assert.throws(() => collectSchemaRegistry({ orphan }), TypeError);
  const raw = Object.create(first);

  assert.throws(() => collectSchemaRegistry({ raw }), TypeError);
  assert.throws(
    () =>
      defineTable({
        role: 'entity',
        projection: 'feature',
        kind: 'missing-id',
        description: 'Missing identity'
      })('bad_identity', { body: text() }),
    TypeError
  );
  assert.throws(
    () => defineTable({ role: 'internal', reason: ' ' })('internal', { id: integer() }),
    TypeError
  );
  assert.throws(
    () =>
      defineTable({
        role: 'entity',
        projection: 'feature',
        kind: 'note',
        description: 'Notes',
        textColumns: ['missing']
      })('broken', { id: integer() }),
    TypeError
  );
});
