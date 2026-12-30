/** What makes two database files equal, and which files this version accepts. */

/** A synchronous connection that reads integers as `bigint` and blobs as `Uint8Array`. */
export interface SnapshotReader {
  rows(query: string): Iterable<Record<string, unknown>>;
  exec(statements: string): void;
  sha256(): SnapshotHash;
}

interface SnapshotHash {
  update(data: string): unknown;
  digest(encoding: 'hex'): string;
}

// SQLite retains DDL source text. Line endings outside quoted values and identifiers are whitespace.
function schemaSqlText(value: string): string {
  if (!value.includes('\r\n')) return value;

  const tokens =
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*\n?|\/\*[\s\S]*?\*\/|\r\n/g;

  return value.replace(tokens, (token) =>
    token === '\r\n' || token.startsWith('--') || token.startsWith('/*')
      ? token.replaceAll('\r\n', '\n')
      : token
  );
}

function schemaSqlIdentity(reader: SnapshotReader): string {
  return JSON.stringify(
    [...reader.rows('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name')],
    (key, value: unknown) =>
      key === 'sql' && typeof value === 'string' ? schemaSqlText(value) : value
  );
}

/** Exact migrator-owned schema identity, including Drizzle receipts and trigger SQL. */
export function schemaIdentity(reader: SnapshotReader): string {
  const schema = schemaSqlIdentity(reader);
  const migrations = [
    ...reader.rows('SELECT id,name,hash,created_at FROM __drizzle_migrations ORDER BY id')
  ];
  const hash = reader.sha256();

  hash.update(
    JSON.stringify({ schema, migrations }, (_, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );

  return hash.digest('hex');
}

/** The videos of shorts are drawn from the rows beside them, and are far too large to hash. */
const reproducible: ReadonlySet<unknown> = new Set(['short_videos']);

/**
 * Stable logical fingerprint, independent of journal state, header counters and what the library
 * can make again.
 */
export function contentIdentity(reader: SnapshotReader): string {
  const hash = reader.sha256();

  hash.update(schemaIdentity(reader));

  for (const { name } of reader.rows(
    "SELECT name FROM sqlite_schema WHERE type='table' AND (name NOT LIKE 'sqlite_%' OR name='sqlite_sequence') ORDER BY name"
  )) {
    if (typeof name !== 'string') throw new TypeError('Invalid SQLite table name');

    if (reproducible.has(name)) continue;

    hash.update(name);
    // Identifiers originate in the already-supported schema, never an operation input.

    for (const row of reader.rows('SELECT * FROM "' + name.replaceAll('"', '""') + '"'))
      hash.update(
        JSON.stringify(row, (_, value: unknown) =>
          typeof value === 'bigint'
            ? { integer: value.toString() }
            : value instanceof Uint8Array
              ? { blob: value.toBase64() }
              : value
        )
      );
  }

  return hash.digest('hex');
}

/**
 * The schema of a library this version migrated itself. Migrations are fixed for a process, so a
 * host retains only this, never a connection.
 */
export class SupportedSchema {
  readonly identity: string;
  private readonly sql: string;

  constructor(migrated: SnapshotReader) {
    this.sql = schemaSqlIdentity(migrated);
    this.identity = schemaIdentity(migrated);
  }

  /** Validates an untrusted file's schema before the integrity checks, which may run it. */
  validate(reader: SnapshotReader): void {
    reader.exec('PRAGMA trusted_schema = OFF;');

    if (schemaSqlIdentity(reader) !== this.sql || schemaIdentity(reader) !== this.identity)
      throw new TypeError('Unsupported snapshot schema');

    reader.exec('PRAGMA trusted_schema = ON; PRAGMA foreign_keys = ON;');

    const integrity = [...reader.rows('PRAGMA integrity_check')];

    if (
      integrity.length !== 1 ||
      integrity[0]?.integrity_check !== 'ok' ||
      [...reader.rows('PRAGMA foreign_key_check')].length > 0
    )
      throw new TypeError('Invalid snapshot integrity');
  }
}
