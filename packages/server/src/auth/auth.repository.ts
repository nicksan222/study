import { Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import type { ChatGptAccount } from '#core/ai';
import type { Transaction } from '#core/database/database.service';
import { preferences } from '#core/database/index';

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

/** Private credential rows; they never leave the process and never enter a backup. */
@Injectable()
export class AuthRepository {
  async account(tx: Transaction): Promise<ChatGptAccount | undefined> {
    const value = await this.value(tx, accountScope, accountKey);

    return value === undefined ? undefined : accountSchema.parse(value);
  }

  async saveAccount(tx: Transaction, account: ChatGptAccount): Promise<void> {
    await this.put(tx, accountScope, accountKey, accountSchema.parse(account));
  }

  async deleteAccount(tx: Transaction): Promise<void> {
    await tx
      .delete(preferences)
      .where(and(eq(preferences.scope, accountScope), eq(preferences.key, accountKey)))
      .run();
  }

  /** The stable identity OpenAI sees for this installation, created on first use. */
  async ensureHostId(tx: Transaction): Promise<string> {
    const saved = await this.value(tx, accountScope, hostIdKey);

    if (saved !== undefined) return z.string().parse(saved);

    const hostId = `urn:uuid:${crypto.randomUUID()}`;

    await this.put(tx, accountScope, hostIdKey, hostId);

    return hostId;
  }

  async apiKeys(tx: Transaction): Promise<Record<string, string>> {
    const rows = await tx
      .select()
      .from(preferences)
      .where(eq(preferences.scope, providerScope))
      .all();

    return Object.fromEntries(
      rows.map((row) => [row.key, z.string().parse(JSON.parse(row.value))])
    );
  }

  /** A null key removes the provider's key. */
  async saveApiKey(tx: Transaction, provider: string, apiKey: string | null): Promise<void> {
    if (apiKey === null)
      await tx
        .delete(preferences)
        .where(and(eq(preferences.scope, providerScope), eq(preferences.key, provider)))
        .run();
    else await this.put(tx, providerScope, provider, apiKey);
  }

  async hasCredentials(tx: Transaction): Promise<boolean> {
    const row = await tx
      .select({ key: preferences.key })
      .from(preferences)
      .where(inArray(preferences.scope, [accountScope, providerScope]))
      .limit(1)
      .get();

    return row !== undefined;
  }

  async deleteCredentials(tx: Transaction): Promise<void> {
    await tx
      .delete(preferences)
      .where(inArray(preferences.scope, [accountScope, providerScope]))
      .run();
  }

  private async value(tx: Transaction, scope: string, key: string): Promise<unknown> {
    const row = await tx
      .select({ value: preferences.value })
      .from(preferences)
      .where(and(eq(preferences.scope, scope), eq(preferences.key, key)))
      .get();

    return row === undefined ? undefined : JSON.parse(row.value);
  }

  private async put(tx: Transaction, scope: string, key: string, value: unknown): Promise<void> {
    const encoded = JSON.stringify(value);

    await tx
      .insert(preferences)
      .values({ scope, key, value: encoded })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value: encoded } })
      .run();
  }
}
