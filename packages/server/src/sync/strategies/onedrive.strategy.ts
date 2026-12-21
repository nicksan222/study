import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Fetch } from '#core/http';

import { syncConflict } from '../errors.ts';
import { decoded, failure } from '../support/provider-response.ts';
import { listedFolder, RemoteStore } from '../support/remote-store.ts';
import type { RemoteObject } from '../sync.types.ts';
import { SyncProvider, SyncProviderStrategy } from './sync-provider.strategy.ts';
import type { SyncOAuth } from './sync-provider.strategy.ts';

const GRAPH = 'https://graph.microsoft.com/v1.0';

/** The app's own folder, `Apps/<app name>` in the user's drive, created on first use. */
const APP_FOLDER = `${GRAPH}/me/drive/special/approot`;

/** Larger files go through an upload session, as OneDrive's simple upload once capped at 4 MiB. */
export const SIMPLE_UPLOAD_LIMIT = 4 * 1024 * 1024;

/** Upload session fragments must be multiples of 320 KiB; Graph suggests 5 to 10 MiB. */
export const UPLOAD_FRAGMENT = 32 * 320 * 1024;

/** Graph's pre-authenticated download and upload session addresses. */
const httpsUrl = z.url({ protocol: /^https$/ });

const itemSchema = z.object({ eTag: z.string().min(1) });

const downloadSchema = itemSchema.extend({ '@microsoft.graph.downloadUrl': httpsUrl });

const sessionSchema = z.object({ uploadUrl: httpsUrl });

const childrenSchema = z.object({
  value: z.array(z.object({ name: z.string(), file: z.object({}).optional() })),
  // The next page is fetched with the account's token, so it must stay on Graph.
  '@odata.nextLink': z.url({ protocol: /^https$/, hostname: /^graph\.microsoft\.com$/ }).optional()
});

const accountSchema = z.object({
  mail: z.string().nullish(),
  userPrincipalName: z.string().nullish(),
  displayName: z.string().nullish()
});

/** The Graph address of `path` in the app folder, or of its `action` such as `content`. */
function item(path: string, action?: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/');

  return `${APP_FOLDER}:/${encoded}${action ? `:/${action}` : ''}`;
}

/** The precondition `ifVersion` names: the item's current eTag, or that there is no item. */
function preconditions(ifVersion: string | undefined): Record<string, string> {
  if (ifVersion === undefined) return {};

  return ifVersion === 'absent' ? { 'If-None-Match': '*' } : { 'If-Match': ifVersion };
}

/**
 * Whether a conditional write was refused because the item moved: Graph answers 412 when an
 * `If-Match` eTag is stale, and 409 when `conflictBehavior=fail` meets an existing item.
 */
async function conflicted(response: Response, ifVersion: string | undefined): Promise<boolean> {
  if (response.status !== 412 && (response.status !== 409 || ifVersion === undefined)) return false;

  await response.body?.cancel();

  return true;
}

/** The app folder as a flat store: object `name` is the file at that path, its version the eTag. */
class OneDriveStore extends RemoteStore {
  constructor(
    private readonly request: Fetch,
    private readonly unsigned: Fetch
  ) {
    super();
  }

  async get(name: string): Promise<RemoteObject | undefined> {
    const response = await this.request(item(name));

    if (response.status === 404) {
      await response.body?.cancel();

      return undefined;
    }

    if (!response.ok) return failure(response);

    // The eTag is read before the bytes: should the file change in between, the bytes are newer
    // than the version, and a write conditioned on it conflicts instead of losing that change.
    const metadata = await decoded(response, downloadSchema);
    const content = await this.unsigned(metadata['@microsoft.graph.downloadUrl']);

    if (!content.ok) return failure(content);

    return { bytes: await content.bytes(), version: metadata.eTag };
  }

  async put(name: string, bytes: Uint8Array, ifVersion?: string | 'absent'): Promise<string> {
    const response =
      bytes.length > SIMPLE_UPLOAD_LIMIT
        ? await this.uploadSession(name, bytes, ifVersion)
        : await this.request(this.simpleUpload(name, ifVersion), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', ...preconditions(ifVersion) },
            body: bytes.slice()
          });

    if (await conflicted(response, ifVersion)) throw syncConflict();

    if (!response.ok) return failure(response);

    return (await decoded(response, itemSchema)).eTag;
  }

  async list(prefix: string): Promise<readonly string[]> {
    const { folder, start } = listedFolder(prefix);
    const names: string[] = [];
    const url = new URL(
      folder === '' ? `${APP_FOLDER}/children` : item(folder.slice(0, -1), 'children')
    );

    url.searchParams.set('$select', 'name,file');
    let response = await this.request(url);

    // A folder never written does not exist yet.
    if (response.status === 404) {
      await response.body?.cancel();

      return [];
    }

    for (;;) {
      if (!response.ok) return failure(response);

      const page = await decoded(response, childrenSchema);

      for (const entry of page.value)
        if (entry.file && entry.name.startsWith(start)) names.push(folder + entry.name);

      if (!page['@odata.nextLink']) return names;

      response = await this.request(page['@odata.nextLink']);
    }
  }

  private simpleUpload(name: string, ifVersion: string | undefined): URL {
    const url = new URL(item(name, 'content'));

    if (ifVersion === 'absent') url.searchParams.set('@microsoft.graph.conflictBehavior', 'fail');

    return url;
  }

  /** Uploads through a session; answers with the refusal, or the committed item, that ends it. */
  private async uploadSession(
    name: string,
    bytes: Uint8Array,
    ifVersion: string | undefined
  ): Promise<Response> {
    const created = await this.request(item(name, 'createUploadSession'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...preconditions(ifVersion) },
      body: JSON.stringify({
        item: { '@microsoft.graph.conflictBehavior': ifVersion === 'absent' ? 'fail' : 'replace' }
      })
    });

    if (!created.ok) return created;

    const { uploadUrl } = await decoded(created, sessionSchema);

    for (let offset = 0; ; offset += UPLOAD_FRAGMENT) {
      const end = Math.min(offset + UPLOAD_FRAGMENT, bytes.length);
      const response = await this.unsigned(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${bytes.length}` },
        body: bytes.slice(offset, end)
      });

      // 202 accepts a fragment and asks for the next; anything else ends the session.
      if (response.status === 202 && end < bytes.length) {
        await response.body?.cancel();
        continue;
      }

      if (!response.ok) {
        const cancelled = await this.unsigned(uploadUrl, { method: 'DELETE' }).catch(
          () => undefined
        );

        await cancelled?.body?.cancel();
      }

      return response;
    }
  }
}

/** OneDrive through Microsoft Graph: Study sees only its app folder, never the user's files. */
@SyncProviderStrategy()
@Injectable()
export class OneDriveSyncProvider extends SyncProvider {
  readonly id = 'onedrive';
  readonly name = 'OneDrive';
  readonly clientIdVariable = 'STUDY_ONEDRIVE_CLIENT_ID';

  readonly oauth: SyncOAuth = {
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    // `offline_access` is what grants the refresh token.
    scopes: ['Files.ReadWrite.AppFolder', 'offline_access', 'User.Read'],
    loopbackPort: 47_392
  };

  async account(request: Fetch): Promise<string> {
    const response = await request(`${GRAPH}/me?$select=mail,userPrincipalName,displayName`);

    if (!response.ok) return failure(response);

    const account = await decoded(response, accountSchema);

    return account.mail ?? account.userPrincipalName ?? account.displayName ?? '';
  }

  remote(request: Fetch, unsigned: Fetch): RemoteStore {
    return new OneDriveStore(request, unsigned);
  }
}
