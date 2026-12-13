import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { ChatGptAccount } from '#core/ai';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { and, eq, inArray, or, preferences } from '#core/database/index';
import type { LiveDatabase, LiveTransaction } from '#core/database/live-database';

const accountScope = 'private.chatgpt';

const providerScope = 'private.ai-providers';

const accountKey = 'account';

const hostIdKey = 'host-id';

const accountSchema = z.object({
  modelGrant: z
    .object({
      provider: z.enum(['huggingface', 'openrouter-signin']),
      accessToken: z.string().min(1),
      expiresAt: z.number().nullable(),
      username: z.string().optional()
    })
    .optional(),
  subject: z.string(),
  clientId: z.string(),
  refreshToken: z.string().nullable(),
  sharing: z.boolean(),
  email: z.string().optional()
});

const credentialRows = inArray(preferences.scope, [accountScope, providerScope]);

const transferScope = 'private.installation';

const transferKey = 'credentials-transferred';

/** The device file is never offered to sync or to the library backup service. */
@Injectable()
export class AuthRepository implements OnModuleInit, OnApplicationShutdown {
  private device!: LiveDatabase;

  constructor(private readonly database: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    this.device = await this.database.openDevice();

    try {
      const restore = await this.database.appliedRestoreGeneration();

      await this.database.transaction(['auth'], async (tx) => {
        const legacy = await tx.orm.select().from(preferences).where(credentialRows).all();

        // Commit locally before deleting the originals. If startup stops between commits,
        // never re-import a stale account or overwrite a token rotated on this device.
        await this.device.transaction(async (device) => {
          const transferred = await this.value(device, transferScope, transferKey);

          if (restore) {
            if (transferred === restore) return;

            // Restore requires fresh authorization. Keep the installation's host ID.
            await device.orm
              .delete(preferences)
              .where(
                or(
                  eq(preferences.scope, providerScope),
                  and(eq(preferences.scope, accountScope), eq(preferences.key, accountKey))
                )
              )
              .run();
          } else {
            if (transferred) return;

            if (legacy.length) await device.orm.insert(preferences).values(legacy).run();
          }

          await this.put(device, transferScope, transferKey, restore ?? true);
        });

        if (legacy.length) await this.deleteCredentials(tx);
      });
    } catch (error) {
      await this.device.close();

      throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.device?.close();
  }

  account(): Promise<ChatGptAccount | undefined> {
    return this.device.transaction((tx) => this.readAccount(tx));
  }

  private async readAccount(tx: LiveTransaction) {
    const value = await this.value(tx, accountScope, accountKey);

    return value === undefined ? undefined : accountSchema.parse(value);
  }

  async saveAccount(
    account: ChatGptAccount,
    shouldSave?: (saved: ChatGptAccount | undefined) => boolean
  ): Promise<void> {
    const changed = await this.device.transaction(async (tx) => {
      if (shouldSave && !shouldSave(await this.readAccount(tx))) return false;

      await this.put(tx, accountScope, accountKey, accountSchema.parse(account));

      return true;
    });

    if (changed) await this.database.invalidate(['auth']);
  }

  async deleteAccount(): Promise<void> {
    await this.remove(accountScope, accountKey);
  }

  /** The stable identity OpenAI sees for this installation, created on first use. */
  ensureHostId(): Promise<string> {
    return this.device.transaction(async (tx) => {
      const saved = await this.value(tx, accountScope, hostIdKey);

      if (saved !== undefined) return z.string().parse(saved);

      const hostId = `urn:uuid:${crypto.randomUUID()}`;

      await this.put(tx, accountScope, hostIdKey, hostId);

      return hostId;
    });
  }

  apiKeys(): Promise<Record<string, string>> {
    return this.device.transaction(async (tx) => {
      const keys = await tx.orm
        .select()
        .from(preferences)
        .where(eq(preferences.scope, providerScope))
        .all();

      return Object.fromEntries(
        keys.map((row) => [row.key, z.string().parse(JSON.parse(row.value))])
      );
    });
  }

  /** A null key removes the provider's key. */
  async saveApiKey(provider: string, apiKey: string | null): Promise<void> {
    if (apiKey === null) return this.remove(providerScope, provider);

    await this.device.transaction((tx) => this.put(tx, providerScope, provider, apiKey));
    await this.database.invalidate(['auth']);
  }

  async hasCredentials(tx: Transaction): Promise<boolean> {
    const row = await tx.orm
      .select({ key: preferences.key })
      .from(preferences)
      .where(credentialRows)
      .limit(1)
      .get();

    return row !== undefined;
  }

  async deleteCredentials(tx: Transaction): Promise<void> {
    await tx.orm.delete(preferences).where(credentialRows).run();
  }

  private async remove(scope: string, key: string): Promise<void> {
    const removed = await this.device.transaction((tx) =>
      tx.orm
        .delete(preferences)
        .where(and(eq(preferences.scope, scope), eq(preferences.key, key)))
        .returning({ key: preferences.key })
        .get()
    );

    if (removed) await this.database.invalidate(['auth']);
  }

  private async value(tx: LiveTransaction, scope: string, key: string): Promise<unknown> {
    const row = await tx.orm
      .select({ value: preferences.value })
      .from(preferences)
      .where(and(eq(preferences.scope, scope), eq(preferences.key, key)))
      .get();

    return row === undefined ? undefined : JSON.parse(row.value);
  }

  private async put(
    tx: LiveTransaction,
    scope: string,
    key: string,
    value: unknown
  ): Promise<void> {
    const encoded = JSON.stringify(value);

    await tx.orm
      .insert(preferences)
      .values({ scope, key, value: encoded })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value: encoded } })
      .run();
  }
}
