import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, test } from 'vite-plus/test';

import { STUDY_ENVIRONMENT, STUDY_OPTIONS, studyConfig, studyOptions } from './study-options.ts';
import type { StudyOptions } from './study-options.ts';

describe('studyOptions', () => {
  test('reads the environment and applies defaults', () => {
    expect(
      studyOptions(
        {},
        {
          STUDY_DATABASE: '/data/study.sqlite',
          STUDY_MODEL_UPDATE_NOTICES: '0',
          STUDY_DROPBOX_APP_KEY: 'app-key'
        }
      )
    ).toMatchObject({
      databasePath: '/data/study.sqlite',
      modelUpdateNotices: false,
      reconciliationMs: 1_000,
      syncClients: { dropbox: 'app-key' }
    });
    expect(studyOptions({}, { STUDY_DATABASE: '/data/study.sqlite' }).syncClients).toEqual({});
  });

  test('explicit options win over the environment', () => {
    expect(
      studyOptions({ databasePath: ':memory:' }, { STUDY_DATABASE: '/data/study.sqlite' })
        .databasePath
    ).toBe(':memory:');
  });

  test.each([
    [{}, 'STUDY_DATABASE is required'],
    [
      { databasePath: ':memory:', reconciliationMs: 5 },
      'reconciliationMs must be between 10 and 60000'
    ]
  ])('rejects %o', (options, message) => {
    expect(() => studyOptions(options)).toThrow(new RangeError(message));
  });

  test('rejects an environment value outside its schema', () => {
    expect(() =>
      studyOptions({ databasePath: ':memory:' }, { STUDY_MODEL_UPDATE_NOTICES: 'yes' })
    ).toThrow();
  });

  test('explicit options are provided under the injection token', async () => {
    const module = await Test.createTestingModule({
      imports: [studyConfig({ databasePath: ':memory:', reconciliationMs: 50 })]
    }).compile();

    expect(module.get<StudyOptions>(STUDY_OPTIONS)).toMatchObject({
      databasePath: ':memory:',
      reconciliationMs: 50
    });
    await module.close();
  });

  test('the host environment supplies the options the caller leaves unset', async () => {
    @Global()
    @Module({
      providers: [
        { provide: STUDY_ENVIRONMENT, useValue: { STUDY_DATABASE: '/data/study.sqlite' } }
      ],
      exports: [STUDY_ENVIRONMENT]
    })
    class HostModule {}

    const module = await Test.createTestingModule({
      imports: [studyConfig({}), HostModule]
    }).compile();

    expect(module.get<StudyOptions>(STUDY_OPTIONS).databasePath).toBe('/data/study.sqlite');
    await module.close();
  });
});
