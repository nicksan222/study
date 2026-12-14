import { databaseNameFor } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';

interface DatabaseTarget {
  lookup(): Promise<string | undefined>;
  create(): Promise<string>;
  credentials(hostname: string): Promise<{ url: string; authToken: string }>;
}

export abstract class DatabaseProvisioningStrategy {
  protected abstract target(platformKey: string, name: string): Promise<DatabaseTarget>;

  async provision(platformKey: string, username: string, confirmedHostname?: string) {
    const database = await this.target(platformKey, databaseNameFor(username));
    const existing = await database.lookup();

    if (existing !== undefined && existing !== confirmedHostname)
      return { status: 'confirmation_required', hostname: existing } as const;

    // Confirmation authorizes reuse only. Never replace a database that disappeared.
    if (existing === undefined && confirmedHostname !== undefined)
      throw featureErrors.invalidConfiguration('The confirmed database no longer exists');

    const hostname = existing ?? (await database.create());
    const { url, authToken } = await database.credentials(hostname);

    return { status: 'ready', hostname, url, authToken } as const;
  }
}
