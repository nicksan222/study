/** @file Owns private bounded backup artifacts and recoverable SQLite activation at controlled application startup. */

import { StudyError } from '@study/contracts';
import {
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS,
  backupIdSchema,
  backupManifestSchema,
  restoreTokenSchema,
  backupDigestSchema,
  acceptRestoreSchema
} from '@study/contracts';
import type { BackupId, BackupManifest, RestorePreview } from '@study/contracts';
import type { backupScopeSchema, restoreStatusSchema } from '@study/contracts';
import { Db, configureSqliteRuntime } from '@study/db';
import { CryptoHasher } from 'bun';
import type { Clock, FileSystem, Scope } from 'effect';
import { Context, Effect, Schema } from 'effect';

import { orStudyError } from '#server/platform/errors/classify-error';
import { fileSystem, nativePaths, runFileSystemPromise } from '#server/platform/filesystem/index';
import { liveClock } from '#server/platform/time/index';

type BackupScope = typeof backupScopeSchema.Type;

export interface SnapshotPolicy {
  prepare(db: Db): Promise<void>;
  validate(db: Db): Promise<void>;
  inspect(db: Db): Promise<{ scope: BackupScope; identity: string }>;
  blocksRestore(scope: BackupScope): boolean;
}

const journalSchema = Schema.Struct({
  state: Schema.Literals(['restart-required', 'applied', 'target-changed', 'activation-failed']),
  token: restoreTokenSchema,
  backupId: backupIdSchema,
  target: backupDigestSchema,
  restored: backupDigestSchema,
  sha256: backupDigestSchema
});

type Journal = typeof journalSchema.Type;

const magic = Buffer.from('STUDYBK1\n');

const maxArtifact = MAX_BACKUP_BYTES + 16384;

const digest = (bytes: Uint8Array) => new CryptoHasher('sha256').update(bytes).digest('hex');

const invalid = () => new StudyError('invalid_input', 'Invalid or incompatible backup');

const conflict = () =>
  new StudyError('invalid_input', 'Backup operation conflicts with current state');

const { join, dirname } = nativePaths;

/** POSIX file modes, no-follow opens and directory fsync; Windows has none of them. */
const posix = process.platform !== 'win32';

const onDisk = async <A, E>(use: (fs: FileSystem.FileSystem) => Effect.Effect<A, E, Scope.Scope>) =>
  runFileSystemPromise(Effect.scoped(use(await fileSystem)));

const exists = (path: string) => onDisk((fs) => fs.exists(path));

const remove = (path: string) => onDisk((fs) => fs.remove(path, { force: true }));

const restrict = async (path: string, mode: number) => {
  if (posix) await onDisk((fs) => fs.chmod(path, mode));
};

const openRead = (fs: FileSystem.FileSystem, path: string) =>
  fs.open(path, { flag: 'r', noFollow: posix });

const syncFile = (path: string) =>
  onDisk((fs) => Effect.flatMap(openRead(fs, path), (file) => file.sync));

const syncDirectory = async (path: string) => {
  if (posix) await syncFile(path);
};

const removeDatabase = (path: string) =>
  onDisk((fs) =>
    Effect.forEach(['', '-wal', '-shm', '-journal'], (suffix) =>
      fs.remove(path + suffix, { force: true })
    )
  );

async function privateDirectory(path: string) {
  await onDisk((fs) => fs.makeDirectory(path, { recursive: true, mode: 0o700 }));

  if ((await onDisk((fs) => fs.lstat(path))).type !== 'Directory') throw invalid();

  await restrict(path, 0o700);
}

const boundedRead = (path: string, maximum: number): Promise<Buffer> =>
  onDisk((fs) =>
    Effect.gen(function* () {
      const file = yield* openRead(fs, path);
      const stat = yield* file.stat;
      const size = Number(stat.size);

      if (stat.type !== 'File' || size > maximum || size < 1) throw invalid();

      const result = Buffer.allocUnsafe(size + 1);
      let offset = 0;

      while (offset < result.length) {
        const read = Number(yield* file.read(result.subarray(offset)));

        if (read === 0) break;

        offset += read;
      }

      if (offset !== size) throw invalid();

      return result.subarray(0, size);
    })
  );

const writeExclusive = (path: string, bytes: Uint8Array | string) =>
  onDisk((fs) =>
    Effect.gen(function* () {
      const file = yield* fs.open(path, { flag: 'wx', mode: 0o600 });

      yield* file.writeAll(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes);
      yield* file.sync;
    })
  );

/** Same-filesystem rename is atomic; the parent entry is durable once its directory syncs. */
const rename = (from: string, to: string) => onDisk((fs) => fs.rename(from, to));

async function durableWrite(path: string, bytes: Uint8Array | string) {
  const temporary = path + '.writing';

  await remove(temporary);
  await writeExclusive(temporary, bytes);
  await rename(temporary, path);
  await syncDirectory(dirname(path));
}

function encode(manifest: BackupManifest, bytes: Uint8Array) {
  const json = Buffer.from(JSON.stringify(manifest));

  const size = Buffer.alloc(4);

  size.writeUInt32BE(json.length);

  return Buffer.concat([magic, size, json, bytes]);
}

function decode(bytes: Buffer) {
  if (
    bytes.length > maxArtifact ||
    bytes.length < magic.length + 4 ||
    !bytes.subarray(0, magic.length).equals(magic)
  )
    throw invalid();

  const size = bytes.readUInt32BE(magic.length);

  const start = magic.length + 4;

  if (size > 8192 || start + size >= bytes.length) throw invalid();

  const manifest = Schema.decodeUnknownSync(backupManifestSchema)(
    JSON.parse(bytes.subarray(start, start + size).toString('utf8'))
  );

  const sqlite = bytes.subarray(start + size);

  if (sqlite.length !== manifest.bytes || digest(sqlite) !== manifest.sha256) throw invalid();

  return { manifest, sqlite };
}

async function writeJournal(root: string, value: Journal) {
  await durableWrite(
    join(root, 'restore.json'),
    JSON.stringify(Schema.decodeUnknownSync(journalSchema)(value))
  );
}

async function readJournal(root: string): Promise<Journal | undefined> {
  const path = join(root, 'restore.json');

  return (await exists(path))
    ? Schema.decodeUnknownSync(journalSchema)(
        JSON.parse((await boundedRead(path, 4096)).toString('utf8'))
      )
    : undefined;
}

const readDirectory = (path: string) => onDisk((fs) => fs.readDirectory(path));

async function withSnapshot<A>(path: string, use: (snapshot: Db) => Promise<A> | A): Promise<A> {
  const snapshot = await Db.openSnapshot(path);

  try {
    return await use(snapshot);
  } finally {
    snapshot.close();
  }
}

/** Validate a snapshot file and inspect it under the policy; a manifest must match exactly. */
async function validateSnapshot(policy: SnapshotPolicy, path: string, manifest?: BackupManifest) {
  const schema = await Db.validateSnapshot(path);

  return withSnapshot(path, async (snapshot) => {
    await policy.validate(snapshot);

    const { scope, identity } = await policy.inspect(snapshot);

    if (
      manifest &&
      (manifest.schema !== schema || JSON.stringify(scope) !== JSON.stringify(manifest.scope))
    )
      throw invalid();

    return { schema, scope, identity };
  });
}

/** Removes interrupted temporaries and returns the journal only when a restore awaits activation. */
async function pendingActivation(root: string): Promise<Journal | undefined> {
  await privateDirectory(root);
  await removeDatabase(join(root, 'scratch.sqlite'));

  for (const name of await readDirectory(root)) {
    if (
      /^(scratch|previous)\.sqlite\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.partial$/i.test(
        name
      ) ||
      (name.endsWith('.studybackup.writing') &&
        Schema.is(backupIdSchema)(name.slice(0, -'.studybackup.writing'.length)))
    )
      await remove(join(root, name));
  }

  for (const name of ['restore.sqlite.writing', 'restore.json.writing'])
    await remove(join(root, name));

  const journal = await readJournal(root);

  if (journal?.state === 'restart-required') return journal;

  await removeDatabase(join(root, 'restore.sqlite'));
}

/** One owner per App; all public operations share its overlap fence. */
export class ManagedBackups {
  readonly root: string;
  private closed = false;
  private active: Promise<void> | undefined;
  private preview: RestorePreview | undefined;

  private readonly db: Db;
  private readonly policy: SnapshotPolicy;
  private readonly clock: Clock.Clock;

  constructor(db: Db, policy: SnapshotPolicy, clock: Clock.Clock = liveClock()) {
    this.db = db;
    this.policy = policy;
    this.clock = clock;
    this.root = db.path + '.backups';
  }

  private artifact(id: BackupId) {
    return join(this.root, Schema.decodeUnknownSync(backupIdSchema)(id) + '.studybackup');
  }

  private async exclusive<A>(work: () => Promise<A> | A): Promise<A> {
    if (this.active || this.closed) throw conflict();

    let release!: () => void;

    this.active = new Promise<void>((resolve) => {
      release = resolve;
    });

    try {
      if (this.db.path === ':memory:')
        throw new StudyError('unsupported', 'Backups require a file database');

      await privateDirectory(this.root);

      return await work();
    } catch (cause) {
      throw orStudyError('invalid_input', 'Backup operation failed')(cause);
    } finally {
      this.active = undefined;
      release();
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.active;
  }

  private async assertMutable() {
    if ((await readJournal(this.root))?.state === 'restart-required') throw conflict();
  }

  private async capacity() {
    if ((await this.names()).length >= MAX_MANAGED_BACKUPS) throw conflict();
  }

  private async names() {
    const names = (await readDirectory(this.root)).filter((name) => name.endsWith('.studybackup'));

    if (names.length > MAX_MANAGED_BACKUPS) throw invalid();

    return names;
  }

  private async validatedArtifact(id: BackupId, scratch: string) {
    const artifact = decode(await boundedRead(this.artifact(id), maxArtifact));

    if (artifact.manifest.id !== id) throw invalid();

    await writeExclusive(scratch, artifact.sqlite);

    const detail = await validateSnapshot(this.policy, scratch, artifact.manifest);

    return { ...artifact, ...detail };
  }

  private async scratch<A>(work: (path: string) => Promise<A> | A): Promise<A> {
    const path = join(this.root, 'scratch.sqlite');

    await removeDatabase(path);

    try {
      return await work(path);
    } finally {
      await removeDatabase(path);
    }
  }

  create(): Promise<BackupManifest> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();
        await this.capacity();
        await this.db.snapshot(path, MAX_BACKUP_BYTES);

        if (Number((await onDisk((fs) => fs.lstat(path))).size) > MAX_BACKUP_BYTES) throw invalid();

        await restrict(path, 0o600);

        await withSnapshot(path, async (snapshot) => {
          await this.policy.prepare(snapshot);
          // Rebuild exported pages after credential deletion: no freelist/WAL credential residue.
          snapshot.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE; VACUUM;');
        });

        const { schema, scope } = await validateSnapshot(this.policy, path);

        const bytes = await boundedRead(path, MAX_BACKUP_BYTES);

        const manifest = Schema.decodeUnknownSync(backupManifestSchema)({
          format: 'study-managed-backup',
          version: 2,
          id: crypto.randomUUID(),
          createdAtMs: this.clock.currentTimeMillisUnsafe(),
          schema,
          sha256: digest(bytes),
          bytes: bytes.length,
          scope,
          credentials: 'excluded',
          nativeWork: 'preserved',
          compatibility: 'exact-schema'
        });

        await durableWrite(this.artifact(manifest.id), encode(manifest, bytes));

        return manifest;
      })
    );
  }

  list(): Promise<readonly BackupManifest[]> {
    return this.exclusive(async () => {
      const manifests: BackupManifest[] = [];

      for (const name of await this.names()) {
        const id = Schema.decodeUnknownSync(backupIdSchema)(name.slice(0, -'.studybackup'.length));
        const bytes = await boundedRead(this.artifact(id), maxArtifact);
        let manifest: BackupManifest;

        try {
          ({ manifest } = decode(bytes));
        } catch {
          // Preserve incompatible artifacts without hiding usable backups. File I/O still fails.
          continue;
        }

        if (manifest.id === id) manifests.push(manifest);
      }

      return manifests.sort((a, b) => b.createdAtMs - a.createdAtMs);
    });
  }

  read(id: BackupId): Promise<string> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.validatedArtifact(id, path);

        return (await boundedRead(this.artifact(id), maxArtifact)).toString('base64');
      })
    );
  }

  import(bytes: string): Promise<BackupManifest> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();
        await this.capacity();

        if (
          bytes.length > Math.ceil(maxArtifact / 3) * 4 ||
          !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(bytes)
        )
          throw invalid();

        const artifact = decode(Buffer.from(bytes, 'base64'));

        await writeExclusive(path, artifact.sqlite);
        await validateSnapshot(this.policy, path, artifact.manifest);
        // Imported unused pages are untrusted too; export only compact canonical live pages.
        await withSnapshot(path, (snapshot) => {
          snapshot.exec('PRAGMA journal_mode = DELETE; VACUUM;');
        });

        const compact = await boundedRead(path, MAX_BACKUP_BYTES);

        const manifest = {
          ...artifact.manifest,
          id: Schema.decodeUnknownSync(backupIdSchema)(crypto.randomUUID()),
          sha256: digest(compact),
          bytes: compact.length
        };

        await durableWrite(this.artifact(manifest.id), encode(manifest, compact));

        return manifest;
      })
    );
  }

  delete(id: BackupId): Promise<void> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await remove(this.artifact(id));

      if (this.preview?.backup.id === id) this.preview = undefined;

      await syncDirectory(this.root);
    });
  }

  previewRestore(id: BackupId): Promise<RestorePreview> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();

        const { manifest } = await this.validatedArtifact(id, path);

        const { scope: current, identity: target } = await this.policy.inspect(this.db);

        const preview: RestorePreview = {
          token: Schema.decodeUnknownSync(restoreTokenSchema)(crypto.randomUUID()),
          backup: manifest,
          current,
          target,
          requiresRestart: true,
          requiresSignIn: true,
          replacesAllContent: true,
          backupRetainsDeletedContent: true,
          // Without proven lineage, never overlay numeric barriers from unrelated databases.
          blockedByCurrentBarriers: this.policy.blocksRestore(current)
        };

        this.preview = preview;

        return preview;
      })
    );
  }

  private async acceptedInput(input: typeof acceptRestoreSchema.Type): Promise<boolean> {
    const accepted = await readJournal(this.root);

    return (
      accepted?.token === input.token &&
      accepted.backupId === input.backupId &&
      accepted.target === input.target &&
      accepted.sha256 === input.sha256
    );
  }

  private assertPreview(input: typeof acceptRestoreSchema.Type) {
    const preview = this.preview;

    if (
      !input.acknowledgeReplacement ||
      !preview ||
      preview.token !== input.token ||
      preview.backup.id !== input.backupId ||
      preview.backup.sha256 !== input.sha256 ||
      preview.target !== input.target ||
      preview.blockedByCurrentBarriers
    )
      throw conflict();
  }

  accept(input: typeof acceptRestoreSchema.Type): Promise<typeof restoreStatusSchema.Type> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        input = Schema.decodeUnknownSync(acceptRestoreSchema)(input);

        if (await this.acceptedInput(input)) return this.statusUnsafe();

        await this.assertMutable();
        this.assertPreview(input);

        const artifact = await this.validatedArtifact(input.backupId, path);

        if (artifact.manifest.sha256 !== input.sha256 || this.db.contentIdentity() !== input.target)
          throw conflict();

        const staged = join(this.root, 'restore.sqlite');

        if (await exists(join(this.root, 'previous.sqlite'))) throw conflict();

        await durableWrite(staged, artifact.sqlite);
        await writeJournal(this.root, {
          state: 'restart-required',
          token: input.token,
          backupId: input.backupId,
          target: input.target,
          restored: artifact.identity,
          sha256: input.sha256
        });
        this.preview = undefined;

        return this.statusUnsafe();
      })
    );
  }

  private async statusUnsafe(): Promise<typeof restoreStatusSchema.Type> {
    const journal = await readJournal(this.root);

    return {
      state: journal?.state ?? 'idle',
      backupId: journal?.backupId ?? null,
      recoveryCopy: await exists(join(this.root, 'previous.sqlite'))
    };
  }

  status(): Promise<typeof restoreStatusSchema.Type> {
    return this.exclusive(() => this.statusUnsafe());
  }

  discardRecovery(): Promise<void> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await removeDatabase(join(this.root, 'previous.sqlite'));
      await removeDatabase(join(this.root, 'restore.sqlite'));
      await remove(join(this.root, 'restore.json'));
      await syncDirectory(this.root);
    });
  }

  /** The durable applied token fences revisions even after a crash before runtime acquisition. */
  static async appliedRevisionGeneration(path: string): Promise<string | undefined> {
    if (path === ':memory:') return undefined;

    const journal = await readJournal(path + '.backups');

    return journal?.state === 'applied' ? journal.token : undefined;
  }

  /** Runs before any App connection/auth/worker is acquired. Never replaces an open connection. */
  static async activate(path: string, policy: SnapshotPolicy): Promise<void> {
    const root = path + '.backups';

    if (path === ':memory:' || !(await exists(root))) return;

    const journal = await pendingActivation(root);

    if (!journal) return;

    const staged = join(root, 'restore.sqlite');
    const previous = join(root, 'previous.sqlite');
    const record = (state: Journal['state']) => writeJournal(root, { ...journal, state });
    const abandon = async (state: Journal['state']) => {
      await record(state);
      await removeDatabase(staged);
    };

    // Runtime setup must succeed before an accepted restore can be classified as incompatible.
    await configureSqliteRuntime();

    // Recover the target before activation without applying migrations.
    let current: Db | undefined;

    try {
      current = await Db.openSnapshot(path);
    } catch {
      // A changed schema cannot activate format 1; ordinary startup may migrate the target.
      return abandon('activation-failed');
    }

    try {
      const identity = current.contentIdentity();

      if (identity === journal.restored && (await exists(previous))) {
        // Crash after atomic replacement and before recording activation.
        await policy.validate(current);

        return await record('applied');
      }

      if (identity !== journal.target) return await abandon('target-changed');

      await verifyStaged(policy, staged, journal);

      // Exactly one explicit private, durable rollback copy; retained until discardRecovery.
      await removeDatabase(previous);
      await current.snapshot(previous, MAX_BACKUP_BYTES);
      await restrict(previous, 0o600);
      await syncFile(previous);
      await syncDirectory(root);
      current.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
      current.close();
      current = undefined;
      await remove(path + '-wal');
      await remove(path + '-shm');
      // Same filesystem, one atomic replacement: after failure the target is old or new.
      await rename(staged, path);
      await syncFile(path);
      await syncDirectory(dirname(path));
      await syncDirectory(root);
      await record('applied');
    } catch (cause) {
      if (!current) throw cause;

      // Pre-commit failure leaves the old database usable and exposes an explicit retry boundary.
      await abandon('activation-failed');
    } finally {
      current?.close();
    }
  }
}

/** The staged file must still be the accepted bytes and restore the accepted content. */
async function verifyStaged(policy: SnapshotPolicy, staged: string, journal: Journal) {
  if (digest(await boundedRead(staged, MAX_BACKUP_BYTES)) !== journal.sha256) throw invalid();

  if ((await validateSnapshot(policy, staged)).identity !== journal.restored) throw invalid();
}

/** The backup operations the System feature reaches through `BackupStorage`. */
type BackupOwner = Pick<
  ManagedBackups,
  | 'create'
  | 'list'
  | 'read'
  | 'import'
  | 'delete'
  | 'previewRestore'
  | 'accept'
  | 'status'
  | 'discardRecovery'
>;

export class BackupStorage extends Context.Service<
  BackupStorage,
  { readonly owner: BackupOwner }
>()('study/capabilities/BackupStorage') {}
