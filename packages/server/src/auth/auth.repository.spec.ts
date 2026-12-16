import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { preferences } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { AuthRepository } from './auth.repository.ts';

const account = {
  subject: 'student',
  clientId: 'client',
  refreshToken: null,
  sharing: false
};

describe('AuthRepository', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let repository: AuthRepository;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [AuthRepository]
    }).compile();
    await module.init();
    database = module.get(DatabaseService);
    repository = module.get(AuthRepository);
  });

  afterEach(() => module?.close());

  test('keeps the installation identity when the account is removed', async () => {
    const hostId = await database.transaction([], (tx) => repository.ensureHostId(tx));

    expect(hostId).toMatch(/^urn:uuid:/);
    await database.transaction([], (tx) => repository.saveAccount(tx, account));

    expect(await database.read((tx) => repository.account(tx))).toStrictEqual(account);
    await database.transaction([], (tx) => repository.deleteAccount(tx));
    expect(await database.read((tx) => repository.account(tx))).toBeUndefined();
    expect(await database.transaction([], (tx) => repository.ensureHostId(tx))).toBe(hostId);
  });

  test('removes credentials without removing unrelated preferences', async () => {
    const preference = { scope: 'workspace', key: 'test-preference', value: 'true' };

    await database.transaction([], async (tx) => {
      await tx.orm.insert(preferences).values(preference).run();
      await repository.saveAccount(tx, account);
      await repository.saveApiKey(tx, 'anthropic', 'secret');
    });
    expect(await database.read((tx) => repository.hasCredentials(tx))).toBe(true);

    await database.transaction([], (tx) => repository.deleteCredentials(tx));

    expect(await database.read((tx) => repository.hasCredentials(tx))).toBe(false);
    expect(await database.read((tx) => tx.orm.select().from(preferences).all())).toContainEqual(
      preference
    );
  });
});
