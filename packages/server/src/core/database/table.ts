import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { SQLiteTable, sqliteTable } from 'drizzle-orm/sqlite-core';

type EntityTableMetadata = {
  readonly role: 'entity';
  readonly kind: string;
  readonly description: string;
  readonly idColumn?: string;
  readonly projection: 'feature';
  readonly textColumns?: readonly string[];
};

type TableSearchMetadata =
  | EntityTableMetadata
  | { readonly role: 'contributes'; readonly entity: string }
  | { readonly role: 'internal'; readonly reason: string };

interface RegisteredTable {
  readonly name: string;
  readonly table: SQLiteTable;
  readonly metadata: TableSearchMetadata;
}

interface RegisteredEntity extends RegisteredTable {
  readonly metadata: EntityTableMetadata;
}

/** The exported Drizzle schema namespace is the sole input to registry discovery. */
type SchemaExports = Readonly<Record<string, unknown>>;

const declarations = new WeakMap<SQLiteTable, TableSearchMetadata>();

/** Require meaningful, stable metadata for every entity, contributor, or internal table. */
function validSearchPolicy(metadata: TableSearchMetadata): boolean {
  if (!metadata) return false;

  switch (metadata.role) {
    case 'entity':
      return (
        metadata.projection === 'feature' &&
        /^[a-z][a-z0-9-]*$/.test(metadata.kind) &&
        !!metadata.description.trim()
      );
    case 'contributes':
      return /^[a-z][a-z0-9-]*$/.test(metadata.entity);
    case 'internal':
      return !!metadata.reason.trim();
    default:
      return false;
  }
}

/** Copy and freeze the declaration so later caller mutation cannot change search behavior. */
function freezeDeclaration(metadata: TableSearchMetadata): TableSearchMetadata {
  if (metadata.role !== 'entity' || !metadata.textColumns) return Object.freeze({ ...metadata });

  return Object.freeze({ ...metadata, textColumns: Object.freeze([...metadata.textColumns]) });
}

/** Preserve Drizzle's builder overloads and actual tables, attaching only external metadata. */
export function defineTable(metadata: TableSearchMetadata): typeof sqliteTable {
  if (!validSearchPolicy(metadata))
    throw new TypeError('A table requires an explicit valid search policy');

  const declaration = freezeDeclaration(metadata);

  return new Proxy(sqliteTable, {
    apply(builder, receiver, args) {
      const table: SQLiteTable = Reflect.apply(builder, receiver, args);

      if (declaration.role === 'entity') {
        const columns = getTableColumns(table);
        const text = declaration.textColumns ?? [];

        if (!columns[declaration.idColumn ?? 'id'])
          throw new TypeError('A searchable entity requires a declared identity column');

        if (text.some((name) => columns[name]?.columnType !== 'SQLiteText'))
          throw new TypeError('Search text columns must be declared text columns');

        if (new Set(text).size !== text.length)
          throw new TypeError('Search text columns must be unique');
      }

      declarations.set(table, declaration);

      return table;
    }
  });
}

/** Discover each exported table once and reject raw declarations or duplicate SQL names. */
function declaredTables(exports: SchemaExports): RegisteredTable[] {
  const tables: RegisteredTable[] = [];
  const seen = new Set<SQLiteTable>();
  const names = new Set<string>();

  for (const value of Object.values(exports)) {
    if (!is(value, SQLiteTable) || seen.has(value)) continue;

    seen.add(value);
    const name = getTableName(value);
    const metadata = declarations.get(value);

    if (!metadata) throw new TypeError(`Table ${name} must be declared through defineTable`);

    if (names.has(name)) throw new TypeError(`Duplicate table ${name}`);

    names.add(name);
    tables.push(Object.freeze({ name, table: value, metadata }));
  }

  return tables.sort((a, b) => a.name.localeCompare(b.name));
}

/** Build unique entity kinds while preserving the validated declarations of their tables. */
function declaredEntities(tables: readonly RegisteredTable[]): RegisteredEntity[] {
  const entities: RegisteredEntity[] = [];
  const kinds = new Set<string>();

  for (const entry of tables) {
    if (entry.metadata.role !== 'entity') continue;

    if (kinds.has(entry.metadata.kind))
      throw new TypeError(`Duplicate searchable entity ${entry.metadata.kind}`);

    kinds.add(entry.metadata.kind);
    entities.push(Object.freeze({ ...entry, metadata: entry.metadata }));
  }

  return entities;
}

/** Derive a deterministic registry from the same exports consumed by Drizzle Kit. */
export function collectSchemaRegistry(exports: SchemaExports): {
  readonly tables: readonly RegisteredTable[];
  readonly entities: readonly RegisteredEntity[];
} {
  const tables = declaredTables(exports);
  const entities = declaredEntities(tables);
  const kinds = new Set(entities.map(({ metadata }) => metadata.kind));

  for (const { name, metadata } of tables)
    if (metadata.role === 'contributes' && !kinds.has(metadata.entity))
      throw new TypeError(`Table ${name} contributes to unknown entity ${metadata.entity}`);

  return Object.freeze({ tables: Object.freeze(tables), entities: Object.freeze(entities) });
}
