import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { preferences } from '../core/database/index.ts';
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

  test('keeps the installation identity while the account and generation change', () => {
    const hostId = database.transaction([], (tx) => repository.ensureHostId(tx));

    expect(hostId).toMatch(/^urn:uuid:/);
    expect(database.read((tx) => repository.credentialGeneration(tx))).toBe('initial');
    database.transaction([], (tx) => repository.saveAccount(tx, account));
    const savedGeneration = database.read((tx) => repository.credentialGeneration(tx));

    expect(savedGeneration).not.toBe('initial');
    expect(database.read((tx) => repository.account(tx))).toStrictEqual(account);
    database.transaction([], (tx) => repository.deleteAccount(tx));
    expect(database.read((tx) => repository.account(tx))).toBeUndefined();
    expect(database.read((tx) => repository.credentialGeneration(tx))).not.toBe(savedGeneration);
    expect(database.transaction([], (tx) => repository.ensureHostId(tx))).toBe(hostId);
  });

  test('removes credentials without removing unrelated preferences', () => {
    const preference = { scope: 'workspace', key: 'test-preference', value: 'true' };

    database.transaction([], (tx) => {
      tx.orm.insert(preferences).values(preference).run();
      repository.saveAccount(tx, account);
      repository.saveApiKey(tx, 'anthropic', 'secret');
    });
    expect(database.read((tx) => repository.hasCredentials(tx))).toBe(true);

    database.transaction([], (tx) => repository.deleteCredentials(tx));

    expect(database.read((tx) => repository.hasCredentials(tx))).toBe(false);
    expect(database.read((tx) => tx.orm.select().from(preferences).all())).toContainEqual(
      preference
    );
  });
});
