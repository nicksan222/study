import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { ChatGptAccount } from '#core/ai';
import type { Transaction } from '#core/database/database.service';
import { and, eq, inArray, preferences } from '#core/database/index';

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
  account(tx: Transaction): ChatGptAccount | undefined {
    const value = this.value(tx, accountScope, accountKey);

    return value === undefined ? undefined : accountSchema.parse(value);
  }

  saveAccount(tx: Transaction, account: ChatGptAccount): void {
    this.put(tx, accountScope, accountKey, accountSchema.parse(account));
  }

  deleteAccount(tx: Transaction): void {
    tx.orm
      .delete(preferences)
      .where(and(eq(preferences.scope, accountScope), eq(preferences.key, accountKey)))
      .run();
  }

  /** The stable identity OpenAI sees for this installation, created on first use. */
  ensureHostId(tx: Transaction): string {
    const saved = this.value(tx, accountScope, hostIdKey);

    if (saved !== undefined) return z.string().parse(saved);

    const hostId = `urn:uuid:${crypto.randomUUID()}`;

    this.put(tx, accountScope, hostIdKey, hostId);

    return hostId;
  }

  apiKeys(tx: Transaction): Record<string, string> {
    return Object.fromEntries(
      tx.orm
        .select()
        .from(preferences)
        .where(eq(preferences.scope, providerScope))
        .all()
        .map((row) => [row.key, z.string().parse(JSON.parse(row.value))])
    );
  }

  /** A null key removes the provider's key. */
  saveApiKey(tx: Transaction, provider: string, apiKey: string | null): void {
    if (apiKey === null)
      tx.orm
        .delete(preferences)
        .where(and(eq(preferences.scope, providerScope), eq(preferences.key, provider)))
        .run();
    else this.put(tx, providerScope, provider, apiKey);
  }

  hasCredentials(tx: Transaction): boolean {
    return (
      tx.orm
        .select({ key: preferences.key })
        .from(preferences)
        .where(inArray(preferences.scope, [accountScope, providerScope]))
        .limit(1)
        .get() !== undefined
    );
  }

  deleteCredentials(tx: Transaction): void {
    tx.orm
      .delete(preferences)
      .where(inArray(preferences.scope, [accountScope, providerScope]))
      .run();
  }

  private value(tx: Transaction, scope: string, key: string): unknown {
    const row = tx.orm
      .select({ value: preferences.value })
      .from(preferences)
      .where(and(eq(preferences.scope, scope), eq(preferences.key, key)))
      .get();

    return row === undefined ? undefined : JSON.parse(row.value);
  }

  private put(tx: Transaction, scope: string, key: string, value: unknown): void {
    const encoded = JSON.stringify(value);

    tx.orm
      .insert(preferences)
      .values({ scope, key, value: encoded })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value: encoded } })
      .run();
  }
}
