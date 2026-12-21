import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import type { Fetch } from '#core/http';

import { invalidRemote, providerFailed, syncConflict } from '../errors.ts';
import { decoded, failure } from '../support/provider-response.ts';
import { RemoteStore } from '../support/remote-store.ts';
import type { VersionRelation } from '../support/remote-store.ts';
import type { RemoteObject } from '../sync.types.ts';
import { SyncProvider, SyncProviderStrategy } from './sync-provider.strategy.ts';
import type { SyncOAuth } from './sync-provider.strategy.ts';

const DRIVE = 'https://www.googleapis.com/drive/v3';

const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

/** Larger files go through a resumable upload; Drive suggests multipart only for up to 5 MB. */
export const MULTIPART_LIMIT = 5 * 1024 * 1024;

/** Resumable upload chunks must be multiples of 256 KiB, except the last. */
export const UPLOAD_CHUNK = 32 * 256 * 1024;

/** Drive's largest `files.list` page. */
const PAGE_SIZE = 1000;

/**
 * How many of a line's latest records a write keeps besides the root; older ones are deleted, so
 * reading `head` costs the same however often it was written. A read lists twice as many, which
 * leaves room for records a write has not deleted yet.
 */
const WINDOW = 10;

/** Every request carries the account's token, so a resumable session must stay on the API host. */
const sessionUrl = z.url({ protocol: /^https$/, hostname: /^www\.googleapis\.com$/ });

/** A record's place in its line: the root it grew from, how far from it, and its successor's id. */
const linkSchema = z.object({
  root: z.string().min(1),
  seq: z.string().regex(/^\d+$/).transform(Number),
  next: z.string().min(1)
});

type Link = z.output<typeof linkSchema>;

// Files are checked one by one: anything without the expected fields is not the store's.
const fileSchema = z.object({
  id: z.string().min(1),
  createdTime: z.iso.datetime(),
  appProperties: z.record(z.string(), z.string()).optional()
});

interface DriveFile {
  readonly id: string;
  readonly createdTime: string;
  /** Set on the records of a name written conditionally; plain files have none. */
  readonly link?: Link;
}

type LineRecord = DriveFile & { readonly link: Link };

/** A version: the record it names, that record's place in its line, and so its successor's id. */
type Version = Link & { readonly id: string };

/** What a read of a line found, kept so the engine can place versions and a write can prune. */
interface LineRead {
  readonly tip: LineRecord;
  /** The ids of the line the tip is on, back to the root, as far as the listing held them. */
  readonly line: ReadonlySet<string>;
  /** Every listed record's id, so a version on another branch is known to be off the line. */
  readonly listed: ReadonlySet<string>;
  /** The tip's records past the window, latest first; a write after the tip deletes them. */
  readonly stale: readonly LineRecord[];
  /** Whether the listing held every record, so none older than those listed is left over. */
  readonly complete: boolean;
}

const pageSchema = z.object({ nextPageToken: z.string().optional(), files: z.array(z.unknown()) });

const nameSchema = z.object({ name: z.string() });

/** The fields a line's records are read with. */
const RECORD_FIELDS = 'files(id,createdTime,appProperties)';

/** The live files of the app data folder, to which every query is limited. */
const IN_APP_DATA = "'appDataFolder' in parents and trashed = false";

const createdSchema = z.object({ id: z.string().min(1) });

const idsSchema = z.object({ ids: z.array(z.string().min(1)).min(1) });

const accountSchema = z.object({
  user: z.object({ emailAddress: z.string().nullish(), displayName: z.string().nullish() })
});

const errorSchema = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })) })
});

/** The reasons Drive gives a 403 that is a rate limit rather than a refusal. */
const RATE_LIMITS = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

/** Fails with Drive's answer: a 403 for a rate limit is one, and 412 is a moved object. */
async function driveFailure(response: Response): Promise<never> {
  if (response.status === 412) {
    await response.body?.cancel();

    throw syncConflict();
  }

  if (response.status === 403) {
    const body = errorSchema.safeParse(await response.json().catch(() => undefined));

    if (body.data?.error.errors.some(({ reason }) => RATE_LIMITS.has(reason)))
      throw providerFailed(429, response.headers.get('Retry-After'));
  }

  return failure(response);
}

/** A `files.list` query string literal: backslashes and single quotes are escaped. */
function quoted(value: string): string {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

function named(name: string): string {
  return `name = ${quoted(name)} and ${IN_APP_DATA}`;
}

/** The records of the line grown from `root`. */
function lineQuery(name: string, root: string): string {
  return `${named(name)} and appProperties has { key='root' and value=${quoted(root)} }`;
}

function driveFile(file: unknown): DriveFile[] {
  const parsed = fileSchema.safeParse(file);

  if (!parsed.success) return [];

  const { id, createdTime, appProperties } = parsed.data;
  const link = linkSchema.safeParse(appProperties);

  return [link.success ? { id, createdTime, link: link.data } : { id, createdTime }];
}

/** The listed records of the line grown from `root`, besides the root itself. */
function lineRecords(files: readonly unknown[], root: string): LineRecord[] {
  return files
    .flatMap(driveFile)
    .filter((file): file is LineRecord => file.link?.root === root && file.id !== root);
}

function createdAt(record: DriveFile): number {
  return Date.parse(record.createdTime);
}

/** The file created first, by `createdTime` and then id, so every reader picks the same one. */
function earliest(files: readonly DriveFile[]): DriveFile | undefined {
  let first: DriveFile | undefined;

  for (const file of files) {
    const order = first ? createdAt(file) - createdAt(first) : -1;

    if (order < 0 || (order === 0 && first && file.id < first.id)) first = file;
  }

  return first;
}

/** The version `get` reports for a record: its line, itself, and where a write after it lands. */
function lineVersion(id: string, { root, seq, next }: Link): string {
  return `${root}:${seq}:${id}:${next}`;
}

function parsedVersion(version: string): Version | undefined {
  const [root, seq, id, next, ...rest] = version.split(':');
  const link = linkSchema.safeParse({ root, seq, next });

  return link.success && id && rest.length === 0 ? { ...link.data, id } : undefined;
}

/** Which of two branches a line follows: the one further along, then the one that began first. */
function ahead(a: readonly LineRecord[], b: readonly LineRecord[]): number {
  const [tipA, oldestA] = [a[0], a.at(-1)];
  const [tipB, oldestB] = [b[0], b.at(-1)];

  if (!tipA || !oldestA || !tipB || !oldestB) return 0;

  return (
    tipB.link.seq - tipA.link.seq ||
    createdAt(oldestA) - createdAt(oldestB) ||
    (oldestA.id < oldestB.id ? -1 : 1)
  );
}

/**
 * Reads a line from its root and its other listed records, from each record without a listed
 * successor back along `next` ids; listing order plays no part. One such branch is the line.
 * Another is either a stretch of it whose successor the listing does not show yet, all created
 * before the line's oldest listed record, or a fork: a write after a record whose successor's id
 * was deleted and then created again. A fork stays further behind the line than the window, so
 * the line is the branch further along; a version on a fork is off the line.
 */
function line(root: LineRecord, records: readonly LineRecord[]): Omit<LineRead, 'complete'> {
  const ids = new Set(records.map(({ id }) => id));
  const before = new Map(records.map((record) => [record.link.next, record]));
  const branches = records
    .filter(({ link }) => !ids.has(link.next))
    .map((tip) => {
      const walked = [tip];

      for (let record = before.get(tip.id); record && walked.length < records.length;) {
        walked.push(record);
        record = before.get(record.id);
      }

      return walked;
    })
    .sort(ahead);
  const [chosen = [], ...others] = branches;
  const oldest = chosen.at(-1);
  // Records the listing shows ahead of a missing one are still the line's.
  const behind = others.filter(([tip]) => tip && oldest && createdAt(tip) < createdAt(oldest));

  return {
    tip: chosen[0] ?? root,
    line: new Set([root.id, ...chosen.map(({ id }) => id), ...behind.flat().map(({ id }) => id)]),
    listed: ids,
    stale: chosen.slice(WINDOW - 1)
  };
}

/** A multipart/related body of the file's JSON metadata followed by its bytes. */
function multipart(
  metadata: object,
  bytes: Uint8Array
): { type: string; body: Uint8Array<ArrayBuffer> } {
  const boundary = `study-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`
  );
  const tail = encoder.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);

  body.set(head);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);

  return { type: `multipart/related; boundary=${boundary}`, body };
}

/**
 * The app data folder as a store of immutable files. Drive v3 documents no conditional update
 * (its files carry no ETag and it lists no If-Match), but it does document that a file created
 * with an id from `files.generateIds` is created once: a later create with that id answers
 * 409 Conflict and makes no duplicate.
 * https://developers.google.com/workspace/drive/api/guides/create-file#generate-ids
 *
 * An unconditional write is one plain create. The engine writes those only for content-named
 * objects, so copies of a name hold the same bytes; a read takes the earliest all the same.
 *
 * A name written conditionally is a line of records. Each record reserves its successor's id in
 * `appProperties.next` and carries its line's root id and its distance from it, `seq`. A version
 * names the root, `seq`, the record's id and the reserved one. A write after a version creates
 * the record with that reserved id: Drive accepts only the first such create, so of two writers
 * that read the same version one wins and the other gets 409, a conflict. The first write of a
 * name creates a root and lists the name again; when another file is listed earliest it deletes
 * its root and conflicts. A read takes the earliest file, which is the winning root since no
 * earlier root ever deletes itself, then lists that line's latest records besides the root. A
 * write after the latest record deletes, oldest first, those past the latest `WINDOW`; that is
 * best effort, as leftovers only cost a later write more deletes.
 *
 * Assumed, since Drive documents neither: an id from `generateIds` stays reserved however long
 * it goes unused, and a second create with a used id answers 409 rather than failing otherwise.
 *
 * Races Drive leaves open, since it does not document that `files.list` shows a file as soon as
 * its create returns:
 * - Two devices that create a name's first record within that lag can each miss the other and
 *   write on separate lines until the listing shows both; reads then follow the earlier root,
 *   and `relation` tells the engine the other line's versions have diverged, so it reports a
 *   conflict rather than pulling over what the other line held.
 * - A read whose listing lags reports an older record of the line: a write after it conflicts,
 *   and `relation` answers `'behind'`, so the engine retries later rather than pulling it.
 * - A record whose successor's id was deleted, more than `WINDOW` writes back, may be written
 *   after again if Drive lets a deleted id be created again. That forks the line; reads keep
 *   following the branch further along and see the fork as diverged while it is among the
 *   latest `2 * WINDOW` records. Once that many writes follow it, a device whose last agreed
 *   version is on the fork no longer sees it and pulls over its write.
 * - A latest record deleted by anything but this store leaves a line every write after
 *   conflicts with until the record is restored.
 */
class GoogleDriveStore extends RemoteStore {
  private ids: string[] = [];
  private refilling?: Promise<void>;
  /** What the reads found, by the version they reported; a write after one prunes its line. */
  private readonly reads = new Map<string, LineRead>();
  private readonly logger = new Logger('GoogleDriveStore');

  constructor(private readonly request: Fetch) {
    super();
  }

  async get(name: string): Promise<RemoteObject | undefined> {
    const first = await this.earliest(name);

    if (!first) return undefined;

    if (!first.link) return { bytes: await this.download(first.id), version: first.id };

    // The earliest record of a line is its root; one with an earlier `seq` has lost its root.
    if (first.link.root !== first.id || first.link.seq !== 0) throw invalidRemote();

    const root = { ...first, link: first.link };
    const listed = await this.page({
      q: lineQuery(name, root.id),
      orderBy: 'createdTime desc',
      pageSize: String(2 * WINDOW),
      fields: RECORD_FIELDS
    });
    const read = {
      ...line(root, lineRecords(listed.files, root.id)),
      complete: !listed.nextPageToken && listed.files.length < 2 * WINDOW
    };
    const version = lineVersion(read.tip.id, read.tip.link);

    this.reads.set(version, read);

    return { bytes: await this.download(read.tip.id), version };
  }

  async put(name: string, bytes: Uint8Array, ifVersion?: string | 'absent'): Promise<string> {
    if (ifVersion === undefined) {
      const response = await this.upload({ name, parents: ['appDataFolder'] }, bytes);

      if (!response.ok) return driveFailure(response);

      return (await decoded(response, createdSchema)).id;
    }

    return ifVersion === 'absent' ? this.start(name, bytes) : this.extend(name, bytes, ifVersion);
  }

  async list(prefix: string): Promise<readonly string[]> {
    const names = new Set<string>();
    // `name contains` matches the start of a name; the local check keeps exactly the prefix.
    const q = `name contains ${quoted(prefix)} and ${IN_APP_DATA}`;

    for (let pageToken: string | undefined; ;) {
      const page = await this.page({
        q,
        pageSize: String(PAGE_SIZE),
        fields: 'nextPageToken,files(name)',
        ...(pageToken ? { pageToken } : {})
      });

      for (const file of page.files) {
        const listed = nameSchema.safeParse(file);

        if (listed.data?.name.startsWith(prefix)) names.add(listed.data.name);
      }

      if (!page.nextPageToken) return [...names];

      pageToken = page.nextPageToken;
    }
  }

  /**
   * Engine hook: a version this store read places `earlier` on its line or off it; otherwise
   * `seq` tells a lagging read from one at least as far along.
   */
  override relation(earlier: string, later: string): VersionRelation {
    const agreed = parsedVersion(earlier);
    const current = parsedVersion(later);

    if (!agreed || !current || earlier === later) return 'follows';

    if (agreed.root !== current.root) return 'diverged';

    const read = this.reads.get(later);

    if (read?.line.has(agreed.id)) return 'follows';

    if (read?.listed.has(agreed.id) || current.seq === agreed.seq) return 'diverged';

    return current.seq < agreed.seq ? 'behind' : 'follows';
  }

  /** Writes a name's first record, unless another device's file for the name came first. */
  private async start(name: string, bytes: Uint8Array): Promise<string> {
    const root = await this.id();
    const link = { root, seq: 0, next: await this.id() };

    // A fresh id is never taken; a refusal here is Drive's to explain.
    if (!(await this.created(name, bytes, root, link))) throw providerFailed(409);

    // A listing that shows neither file yet, or not the other one, is the race the class describes.
    const first = await this.earliest(name);

    if (first && first.id !== root) {
      await this.remove(root);

      throw syncConflict();
    }

    return lineVersion(root, link);
  }

  /** Writes the record `ifVersion` reserved, then deletes what falls out of the window. */
  private async extend(name: string, bytes: Uint8Array, ifVersion: string): Promise<string> {
    const after = parsedVersion(ifVersion);

    if (!after) throw syncConflict();

    const link = { root: after.root, seq: after.seq + 1, next: await this.id() };

    // Another device wrote after the same version, or, see the class, the record was deleted.
    if (!(await this.created(name, bytes, after.next, link))) throw syncConflict();

    const read = this.reads.get(ifVersion);

    this.reads.delete(ifVersion);

    if (read) await this.prune(name, read);

    return lineVersion(after.next, link);
  }

  /**
   * Deletes up to `WINDOW + 1` of a line's records past the window, oldest first so the rest stay
   * one unbroken line: those older than the read could list, then those it found past the
   * window. The write has already landed, so a failure only stops the pruning; a later write
   * resumes it.
   */
  private async prune(name: string, read: LineRead): Promise<void> {
    try {
      const older = read.complete ? [] : await this.oldest(name, read);

      for (const record of [...older, ...read.stale.toReversed()].slice(0, WINDOW + 1))
        await this.remove(record.id);
    } catch (error) {
      this.logger.warn(`Old sync records were kept: ${String(error)}`);
    }
  }

  /** A line's oldest records besides its root that a read did not list, oldest first. */
  private async oldest(name: string, read: LineRead): Promise<LineRecord[]> {
    const root = read.tip.link.root;
    const { files } = await this.page({
      q: lineQuery(name, root),
      orderBy: 'createdTime',
      pageSize: String(WINDOW + 2),
      fields: RECORD_FIELDS
    });

    return lineRecords(files, root).filter(({ id }) => !read.listed.has(id));
  }

  /** The earliest file of `name`; copies created in the same instant are told apart by id. */
  private async earliest(name: string): Promise<DriveFile | undefined> {
    const { files } = await this.page({
      q: named(name),
      orderBy: 'createdTime',
      pageSize: String(WINDOW),
      fields: RECORD_FIELDS
    });

    return earliest(files.flatMap(driveFile));
  }

  private async page(query: Record<string, string>) {
    const url = new URL(`${DRIVE}/files`);

    url.search = new URLSearchParams({ spaces: 'appDataFolder', ...query }).toString();
    const response = await this.request(url);

    if (!response.ok) return driveFailure(response);

    return decoded(response, pageSchema);
  }

  /** A listed file's bytes; one that is gone while its name is listed leaves the remote broken. */
  private async download(id: string): Promise<Uint8Array> {
    const response = await this.request(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`);

    if (response.status === 404) {
      await response.body?.cancel();

      throw invalidRemote();
    }

    if (!response.ok) return driveFailure(response);

    return response.bytes();
  }

  /** Creates the record `id` of `name`; `false` when Drive already holds a file with that id. */
  private async created(name: string, bytes: Uint8Array, id: string, link: Link) {
    const appProperties = { root: link.root, seq: String(link.seq), next: link.next };
    const response = await this.upload(
      { id, name, parents: ['appDataFolder'], appProperties },
      bytes
    );

    if (response.status === 409) {
      await response.body?.cancel();

      return false;
    }

    if (!response.ok) return driveFailure(response);

    await response.body?.cancel();

    return true;
  }

  private upload(metadata: object, bytes: Uint8Array): Promise<Response> {
    if (bytes.length > MULTIPART_LIMIT) return this.resumable(metadata, bytes);

    const { type, body } = multipart(metadata, bytes);

    return this.request(`${UPLOAD}?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body
    });
  }

  /**
   * Uploads through a resumable session; answers with the refusal, or the created file, that
   * ends it. Drive's examples send the session's chunks without a token but do not say it is
   * unneeded, so they are signed, which is why the session must be on the API host.
   */
  private async resumable(metadata: object, bytes: Uint8Array): Promise<Response> {
    const created = await this.request(`${UPLOAD}?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/octet-stream',
        'X-Upload-Content-Length': String(bytes.length)
      },
      body: JSON.stringify(metadata)
    });

    if (!created.ok) return created;

    await created.body?.cancel();
    const location = sessionUrl.safeParse(created.headers.get('Location'));

    if (!location.success) throw providerFailed(created.status);

    for (let offset = 0; ;) {
      const end = Math.min(offset + UPLOAD_CHUNK, bytes.length);
      const response = await this.request(location.data, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${bytes.length}` },
        body: bytes.slice(offset, end)
      });

      // 308 Resume Incomplete: `Range` names the bytes received so far.
      if (response.status !== 308) return response;

      await response.body?.cancel();
      const received = /^bytes=0-(\d+)$/.exec(response.headers.get('Range') ?? '');
      // Without the header Drive's own sample takes the whole chunk as received.
      const resumed = received ? Number(received[1]) + 1 : end;

      if (resumed <= offset || resumed >= bytes.length) return failure(response);

      offset = resumed;
    }
  }

  private async remove(id: string): Promise<void> {
    const response = await this.request(`${DRIVE}/files/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });

    if (!response.ok && response.status !== 404) return driveFailure(response);

    await response.body?.cancel();
  }

  /** A pre-generated file id; a sync's few conditional writes share one batch request. */
  private async id(): Promise<string> {
    for (;;) {
      const id = this.ids.pop();

      if (id !== undefined) return id;

      this.refilling ??= this.refill().finally(() => {
        this.refilling = undefined;
      });
      await this.refilling;
    }
  }

  private async refill(): Promise<void> {
    const url = new URL(`${DRIVE}/files/generateIds`);

    url.search = new URLSearchParams({
      count: String(WINDOW),
      space: 'appDataFolder',
      type: 'files'
    }).toString();
    const response = await this.request(url);

    if (!response.ok) return driveFailure(response);

    this.ids.push(...(await decoded(response, idsSchema)).ids);
  }
}

/** Google Drive's app data folder: hidden from the user's Drive, and Study sees nothing else. */
@SyncProviderStrategy()
@Injectable()
export class GoogleDriveSyncProvider extends SyncProvider {
  readonly id = 'google-drive';
  readonly name = 'Google Drive';
  readonly clientIdVariable = 'STUDY_GOOGLE_CLIENT_ID';
  readonly clientSecretVariable = 'STUDY_GOOGLE_CLIENT_SECRET';

  readonly oauth: SyncOAuth = {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    // `about.get` accepts this scope too, so the account label needs no other.
    scopes: ['https://www.googleapis.com/auth/drive.appdata'],
    // Offline access grants the refresh token; consent makes Google grant it on every sign-in.
    authorizeParams: { access_type: 'offline', prompt: 'consent' },
    loopbackPort: 47_393
  };

  async account(request: Fetch): Promise<string> {
    const response = await request(`${DRIVE}/about?fields=user(emailAddress,displayName)`);

    if (!response.ok) return driveFailure(response);

    const { user } = await decoded(response, accountSchema);

    return user.emailAddress ?? user.displayName ?? '';
  }

  remote(request: Fetch): RemoteStore {
    return new GoogleDriveStore(request);
  }
}
