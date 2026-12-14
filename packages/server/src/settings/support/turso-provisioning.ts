import { Injectable } from '@nestjs/common';

import { HttpFetch } from '#core/http/http-fetch.service';

import { databaseNameFor } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';
import { tursoDatabase } from './turso-platform.ts';

@Injectable()
export class TursoProvisioning {
  constructor(private readonly http: HttpFetch) {}

  /** The platform key is used only here. A matching name alone never authorizes reuse. */
  async provision(platformKey: string, username: string, confirmedHostname?: string) {
    const databaseName = databaseNameFor(username);

    if (!/^\S+$/.test(platformKey))
      throw featureErrors.invalidInput('Invalid Turso database name or platform key');

    const database = await tursoDatabase(this.http.fetch, platformKey, databaseName);
    const existing = await database.lookup();
    let hostname: string;

    if (existing) {
      verifyEngine(existing.id);

      if (existing.hostname !== confirmedHostname)
        return { status: 'confirmation_required', hostname: existing.hostname } as const;

      hostname = existing.hostname;
    } else {
      // A confirmation only authorizes reuse of the database the user saw.
      if (confirmedHostname !== undefined)
        throw featureErrors.invalidConfiguration('Turso platform request rejected');

      hostname = (await database.create()).hostname;
    }

    const authToken = await database.issueToken();

    return { status: 'ready', url: `turso://${hostname}`, hostname, authToken } as const;
  }
}

function verifyEngine(id: string | undefined) {
  // Turso CLI identifies the Turso engine by byte 5 of the database UUID.
  if (id?.slice(11, 13) !== '10')
    throw featureErrors.invalidConfiguration('This database does not use the Turso engine');
}
