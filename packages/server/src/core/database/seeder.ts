/**
 * Typed seed declarations that live beside each table.
 *
 * Every table file in `schema/` defines one table and its seeder (enforced by
 * `study/table-definition`). A seeder declares how one valid row is generated: which rows it is
 * built from, how their keys map onto its columns, and which values satisfy the table's checks.
 * Callers pass referenced rows, never raw identifiers: referencing columns are removed from the
 * accepted values at the type level.
 *
 * Rows that only exist after a lifecycle step, such as a published version, are declared as a
 * state of their table, which names the values the step writes. The content the step requires,
 * such as a quiz's questions, declares beside its own table that it completes the state, so a
 * table never imports the tables that depend on it. References that need such a row name the
 * state.
 *
 * Every declaration registers itself, so the test fixtures can seed the whole schema without a
 * hand-written scenario. Declarations are inert data: the application never loads drizzle-seed.
 */

import type { InferInsertModel, InferSelectModel, SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

type Row<T extends SQLiteTable> = InferSelectModel<T>;

type Key<T> = keyof T & string;

/** Whether a value of one column type can be stored in the other: widening or narrowing. */
type Compatible<From, To> = [From] extends [To] ? true : [To] extends [From] ? true : false;

/**
 * Referencing columns of `From` mapped to properties of a `To` row with a compatible type.
 * Identifiers of different entities never overlap; a narrower discriminator, such as a quiz
 * version's `kind`, is checked by the database when the row is stored.
 */
type ColumnMap<From extends SQLiteTable, To extends SQLiteTable> = {
  [K in Key<Row<From>>]?: {
    [P in Key<Row<To>>]: Compatible<NonNullable<Row<From>[K]>, NonNullable<Row<To>[P]>> extends true
      ? P
      : never;
  }[Key<Row<To>>];
};

interface ReferenceOptions<To extends SQLiteTable> {
  /** Values the referenced row must hold, such as a discriminating kind. */
  readonly values?: Partial<InferInsertModel<To>>;
  /** A lifecycle state the referenced row must have reached, declared by its seeder. */
  readonly state?: string;
  /**
   * The referenced row is seeded for this row alone and no other reference reuses it, because
   * this row changes what may happen to it, such as a version a receipt retains.
   */
  readonly claims?: boolean;
}

export interface Reference<
  To extends SQLiteTable = SQLiteTable,
  Columns extends object = object,
  Optional extends boolean = boolean
> {
  readonly table: To;
  readonly columns: Columns;
  readonly optional: Optional;
  readonly values: Partial<InferInsertModel<To>>;
  /** Rows in their initial state satisfy references that name no state. */
  readonly state: string | undefined;
  readonly claims: boolean;
}

export type References = Readonly<Record<string, Reference>>;

interface ReferenceBuilder<From extends SQLiteTable> {
  /** A row the seeded row cannot exist without. */
  required<To extends SQLiteTable, const M extends ColumnMap<From, To>>(
    table: To,
    columns: M,
    options?: ReferenceOptions<To>
  ): Reference<To, M, false>;
  /**
   * A row the seeded row may point to; its columns stay null when omitted. Seeding resolves it
   * when it is chosen by `oneOf` or when the values name one of its columns.
   */
  optional<To extends SQLiteTable, const M extends ColumnMap<From, To>>(
    table: To,
    columns: M,
    options?: ReferenceOptions<To>
  ): Reference<To, M, true>;
}

/** Referenced rows: required references are mandatory, optional ones may be omitted. */
export type Rows<R extends References> = {
  [K in keyof R as R[K]['optional'] extends true ? never : K]: Row<R[K]['table']>;
} & {
  [K in keyof R as R[K]['optional'] extends true ? K : never]?: Row<R[K]['table']>;
};

type Referenced<R extends References> = {
  [K in keyof R]: Key<R[K]['columns']>;
}[keyof R];

/** Column values a caller may choose: every column not owned by a reference. */
export type Values<T extends SQLiteTable, R extends References> = Partial<
  Omit<InferInsertModel<T>, Referenced<R>>
>;

/** Values each referenced row must hold, by reference. */
export type Alignment<R extends References> = {
  [K in keyof R]?: Partial<InferInsertModel<R[K]['table']>>;
};

/** A lifecycle step that a stored row may take, such as publication. */
export interface State<T extends SQLiteTable = SQLiteTable> {
  /**
   * Column values the step writes to the row. An SQL value reads rows the step's completions
   * seeded, such as the version a message makes active.
   */
  readonly set: { [K in keyof InferInsertModel<T>]?: InferInsertModel<T>[K] | SQL };
}

/**
 * Rows of this table that must exist before the row a reference names, directly or through
 * another completing table, takes a lifecycle step. Applies only when that row holds the
 * reference's values, such as a quiz kind.
 */
export interface Completion<T extends SQLiteTable, R extends References> {
  readonly reference: keyof R & string;
  readonly state: string;
  /** One entry per row to seed; defaults to one row with generated values. */
  readonly rows?: readonly Values<T, R>[];
}

interface SeederDefinition<T extends SQLiteTable, R extends References> {
  /** Rows this row is generated from, and the columns their keys fill. */
  references?: (reference: ReferenceBuilder<T>) => R;
  /**
   * Optional references of which exactly one must be filled, such as exclusive targets. Seeding
   * fills the first of each group.
   */
  oneOf?: readonly (readonly (keyof R & string)[])[];
  /**
   * Values a referenced row must hold, taken from the rows resolved before it, for relations
   * between referenced rows that no column of this table records.
   */
  align?: (rows: Partial<Rows<R>>) => NoInfer<Alignment<R>>;
  /** Values that satisfy the table's checks and agree with the referenced rows. */
  values?: (rows: Rows<R>) => NoInfer<Values<T, R>>;
  /**
   * A database trigger writes the row when its referenced rows are stored, so seeding reads it
   * instead of inserting it.
   */
  derived?: boolean;
  /** Lifecycle states that references may require of this table's rows. */
  states?: Readonly<Record<string, State<T>>>;
  /** Lifecycle steps of referenced rows that need rows of this table first. */
  completes?: readonly Completion<T, R>[];
}

const seederBrand = Symbol('seeder');

/** How a table's rows are produced: generated by a seeder, or inserted by migrations. */
export interface Seeder<T extends SQLiteTable = SQLiteTable, R extends References = References> {
  readonly [seederBrand]: true;
  readonly table: T;
  readonly migrated: boolean;
  readonly derived: boolean;
  /** Resolved on first use, so tables may reference each other across modules. */
  references(): R;
  /** Optional references seeding fills, so that exclusive targets name exactly one row. */
  readonly chosen: ReadonlySet<string>;
  align(rows: Partial<Rows<R>>): Alignment<R>;
  values(rows: Rows<R>): Values<T, R>;
  readonly states: Readonly<Record<string, State<T>>>;
  readonly completes: readonly Completion<T, R>[];
}

export function isSeeder(value: unknown): value is Seeder {
  return typeof value === 'object' && value !== null && seederBrand in value;
}

function reference<Optional extends boolean>(optional: Optional) {
  return <To extends SQLiteTable, M extends object>(
    table: To,
    columns: M,
    { values = {}, state, claims = false }: ReferenceOptions<To> = {}
  ): Reference<To, M, Optional> => ({ table, columns, optional, values, state, claims });
}

const builder: ReferenceBuilder<SQLiteTable> = {
  required: reference(false),
  optional: reference(true)
};

const registry: Seeder[] = [];

/** Every seeder declared so far, in declaration order. Importing the schema declares them all. */
export function registeredSeeders(): readonly Seeder[] {
  return registry;
}

function seeder<T extends SQLiteTable, R extends References>(
  table: T,
  migrated: boolean,
  definition: SeederDefinition<T, R>
): Seeder<T, R> {
  let references: R | undefined;

  const declared: Seeder<T, R> = Object.freeze({
    [seederBrand]: true as const,
    table,
    migrated,
    derived: definition.derived ?? false,
    references: () => (references ??= definition.references?.(builder) ?? ({} as R)),
    chosen: new Set(definition.oneOf?.map(([first]) => first!)),
    align: (rows: Partial<Rows<R>>) => definition.align?.(rows) ?? {},
    values: (rows: Rows<R>) => definition.values?.(rows) ?? {},
    states: definition.states ?? {},
    completes: definition.completes ?? []
  });

  registry.push(declared as Seeder);

  return declared;
}

/** Declare how rows of a table are generated from the rows they reference. */
export function defineSeeder<T extends SQLiteTable, R extends References = {}>(
  table: T,
  definition: SeederDefinition<T, R> = {}
): Seeder<T, R> {
  return seeder(table, false, definition);
}

/** Declare a vocabulary table whose rows come from migrations; referencing columns use its codes. */
export function defineReferenceData<T extends SQLiteTable>(table: T): Seeder<T, {}> {
  return seeder(table, true, {});
}
