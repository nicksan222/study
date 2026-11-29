/** @file Checks account and API key privacy through native HTTP RPC. */

import { preferences } from '@study/db';
import { test } from '@study/testing';

test.server.stable(
  'auth RPC exposes only public account fields and provider status',
  async ({ expect, rpc }) => {
    rpc.app.store.db.orm
      .insert(preferences)
      .values({
        scope: 'private.chatgpt',
        key: 'account',
        value: JSON.stringify({
          subject: 'person',
          clientId: 'private-client',
          refreshToken: 'private-token',
          sharing: true
        })
      })
      .run();

    expect(await rpc.call('auth.publicAccount', {})).toEqual({
      subject: 'person',
      email: undefined,
      sharing: true
    });
    expect(await rpc.call('auth.status', {})).toStrictEqual({
      signedIn: true,
      email: null,
      sharing: true
    });
    await rpc.call('auth.saveApiKey', { provider: 'anthropic', apiKey: 'rpc-secret' });

    const providers = await rpc.call('auth.providers', {});

    expect(providers.find((provider) => provider.id === 'anthropic')?.configured).toBe(true);
    expect(JSON.stringify(providers)).not.toContain('rpc-secret');
  }
);
