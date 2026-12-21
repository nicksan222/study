import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Fetch } from '#core/http';

import { providerFailed, syncConflict } from '../errors.ts';
import { RemoteStore } from '../support/remote-store.ts';
import type { RemoteObject } from '../sync.types.ts';
import { SyncProvider, SyncProviderStrategy } from './sync-provider.strategy.ts';
import type { SyncOAuth } from './sync-provider.strategy.ts';

const API = 'https://api.dropboxapi.com/2';

const CONTENT = 'https://content.dropboxapi.com/2';

const metadataSchema = z.object({ rev: z.string().min(1) });

const errorSchema = z.object({ error_summary: z.string() });

const listingSchema = z.object({
  entries: z.array(z.object({ '.tag': z.string(), name: z.string() })),
  cursor: z.string(),
  has_more: z.boolean()
});

const accountSchema = z.object({
  email: z.string().optional(),
  name: z.object({ display_name: z.string() }).optional()
});

/** `Dropbox-API-Arg` is a header, so characters past ASCII must be escaped in its JSON. */
function headerArgument(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

/** A 409's `error_summary`, such as `path/not_found/..`; empty for any other answer. */
async function conflictSummary(response: Response): Promise<string> {
  if (response.status !== 409) return '';

  const text = await response.text();

  try {
    return errorSchema.safeParse(JSON.parse(text)).data?.error_summary ?? '';
  } catch {
    return '';
  }
}

async function failure(response: Response): Promise<never> {
  if (!response.bodyUsed) await response.body?.cancel();

  throw providerFailed(response.status, response.headers.get('Retry-After'));
}

async function decoded<S extends z.ZodType>(response: Response, schema: S): Promise<z.output<S>> {
  const parsed = schema.safeParse(await response.json());

  if (!parsed.success) throw providerFailed(response.status);

  return parsed.data;
}

/** The app folder as a flat store: object `name` is the file `/<name>`, its version the `rev`. */
class DropboxStore extends RemoteStore {
  constructor(private readonly request: Fetch) {
    super();
  }

  async get(name: string): Promise<RemoteObject | undefined> {
    const response = await this.request(`${CONTENT}/files/download`, {
      method: 'POST',
      headers: { 'Dropbox-API-Arg': headerArgument({ path: `/${name}` }) }
    });

    if ((await conflictSummary(response)).startsWith('path/not_found')) return undefined;

    if (!response.ok) return failure(response);

    const metadata = metadataSchema.safeParse(
      JSON.parse(response.headers.get('Dropbox-API-Result') ?? 'null')
    );

    if (!metadata.success) throw providerFailed(response.status);

    return { bytes: await response.bytes(), version: metadata.data.rev };
  }

  async put(name: string, bytes: Uint8Array, ifVersion?: string | 'absent'): Promise<string> {
    const mode =
      ifVersion === undefined
        ? 'overwrite'
        : ifVersion === 'absent'
          ? 'add'
          : { '.tag': 'update', update: ifVersion };
    const response = await this.request(`${CONTENT}/files/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': headerArgument({
          path: `/${name}`,
          mode,
          autorename: false,
          mute: true,
          // An `update` whose content is unchanged still conflicts when the rev moved.
          strict_conflict: true
        })
      },
      body: bytes.slice()
    });

    if ((await conflictSummary(response)).startsWith('path/conflict')) throw syncConflict();

    if (!response.ok) return failure(response);

    return (await decoded(response, metadataSchema)).rev;
  }

  async list(prefix: string): Promise<readonly string[]> {
    const slash = prefix.lastIndexOf('/');
    const folder = prefix.slice(0, slash + 1);
    const start = prefix.slice(slash + 1);
    const names: string[] = [];
    // The app folder's root is "", any folder under it `/<path>`; a folder never written is empty.
    let response = await this.call('files/list_folder', {
      path: folder === '' ? '' : `/${folder.slice(0, -1)}`
    });

    if ((await conflictSummary(response.clone())).startsWith('path/not_found')) return [];

    for (;;) {
      if (!response.ok) return failure(response);

      const page = await decoded(response, listingSchema);

      for (const entry of page.entries)
        if (entry['.tag'] === 'file' && entry.name.startsWith(start))
          names.push(folder + entry.name);

      if (!page.has_more) return names;

      response = await this.call('files/list_folder/continue', { cursor: page.cursor });
    }
  }

  private call(endpoint: string, body: unknown): Promise<Response> {
    return this.request(`${API}/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  }
}

/** Dropbox with an app-folder app: Study sees only `Apps/<app name>`, never the user's files. */
@SyncProviderStrategy()
@Injectable()
export class DropboxSyncProvider extends SyncProvider {
  readonly id = 'dropbox';
  readonly name = 'Dropbox';
  readonly clientIdVariable = 'STUDY_DROPBOX_APP_KEY';

  readonly oauth: SyncOAuth = {
    authorizeUrl: 'https://www.dropbox.com/oauth2/authorize',
    tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
    scopes: [
      'account_info.read',
      'files.content.read',
      'files.content.write',
      'files.metadata.read'
    ],
    authorizeParams: { token_access_type: 'offline' },
    // Dropbox compares the redirect with the app's registered URIs exactly, port included.
    loopbackPort: 47_391
  };

  async account(request: Fetch): Promise<string> {
    const response = await request(`${API}/users/get_current_account`, { method: 'POST' });

    if (!response.ok) return failure(response);

    const account = await decoded(response, accountSchema);

    return account.email ?? account.name?.display_name ?? '';
  }

  remote(request: Fetch): RemoteStore {
    return new DropboxStore(request);
  }
}
