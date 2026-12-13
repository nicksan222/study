import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { temporaryDirectory } from '#core/database/files';
import { preferences } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { AuthRepository } from './auth.repository.ts';

const account = {
  subject: 'student',
  clientId: 'client',
  refreshToken: null,
  sharing: false
};

async function open(path: string) {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(path)],
    providers: [AuthRepository]
  }).compile();

  await module.init();

  return {
    database: module.get(DatabaseService),
    repository: module.get(AuthRepository),
    [Symbol.asyncDispose]: () => module.close()
  };
}

test('moves legacy credentials once and keeps the installation identity after sign-out and restart', async () => {
  await using directory = await temporaryDirectory('study-auth-');
  const path = directory.path + '/library.db';
  const preference = { scope: 'workspace', key: 'test-preference', value: 'true' };
  const hostId = 'urn:uuid:' + crypto.randomUUID();
  const legacy = { scope: 'private.chatgpt', key: 'account', value: JSON.stringify(account) };
  const original = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(path)]
  }).compile();

  try {
    await original.init();
    await original.get(DatabaseService).transaction([], (tx) =>
      tx.orm
        .insert(preferences)
        .values([
          preference,
          legacy,
          { scope: 'private.chatgpt', key: 'host-id', value: JSON.stringify(hostId) },
          { scope: 'private.ai-providers', key: 'anthropic', value: '"secret"' }
        ])
        .run()
    );
  } finally {
    await original.close();
  }

  {
    await using first = await open(path);
    const { repository, database } = first;

    expect(await repository.account()).toStrictEqual(account);
    expect(await repository.apiKeys()).toEqual({ anthropic: 'secret' });
    expect(await repository.ensureHostId()).toBe(hostId);
    expect(await database.read((tx) => tx.orm.select().from(preferences).all())).toEqual([
      preference
    ]);
    await repository.deleteAccount();
    await database.transaction([], (tx) => tx.orm.insert(preferences).values(legacy).run());
  }

  await using reopened = await open(path);

  expect(await reopened.repository.account()).toBeUndefined();
  expect(await reopened.repository.apiKeys()).toEqual({ anthropic: 'secret' });
  expect(await reopened.repository.ensureHostId()).toBe(hostId);
  expect(await reopened.database.read((tx) => tx.orm.select().from(preferences).all())).toEqual([
    preference
  ]);
});

test('an applied restore signs out exactly once and preserves the installation identity', async () => {
  await using directory = await temporaryDirectory('study-auth-restore-');
  const path = directory.path + '/library.db';
  let hostId: string;

  {
    await using original = await open(path);

    hostId = await original.repository.ensureHostId();
    await original.repository.saveAccount(account);
    await original.repository.saveApiKey('anthropic', 'old');
  }

  const digest = '0'.repeat(64);

  await Bun.write(
    path + '.backups/restore.json',
    JSON.stringify({
      state: 'applied',
      token: crypto.randomUUID(),
      backupId: crypto.randomUUID(),
      target: digest,
      restored: digest,
      sha256: digest
    })
  );

  {
    await using restored = await open(path);

    expect(await restored.repository.account()).toBeUndefined();
    expect(await restored.repository.apiKeys()).toEqual({});
    expect(await restored.repository.ensureHostId()).toBe(hostId);
    await restored.repository.saveApiKey('anthropic', 'new');
  }

  await using reopened = await open(path);

  expect(await reopened.repository.apiKeys()).toEqual({ anthropic: 'new' });
});
