import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, test } from 'vite-plus/test';

import { STUDY_OPTIONS, studyConfig, studyOptions } from './study-options.ts';
import type { StudyOptions } from './study-options.ts';

describe('studyOptions', () => {
  test('reads the environment and applies defaults', () => {
    expect(
      studyOptions({}, { STUDY_DATABASE: '/data/study.sqlite', STUDY_MODEL_UPDATE_NOTICES: '0' })
    ).toMatchObject({
      databasePath: '/data/study.sqlite',
      modelUpdateNotices: false,
      reconciliationMs: 1_000
    });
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

  test('the configuration namespace serves the same options as the injection token', async () => {
    const module = await Test.createTestingModule({
      imports: [studyConfig({ databasePath: ':memory:', reconciliationMs: 50 })]
    }).compile();

    const options = module.get<StudyOptions>(STUDY_OPTIONS);

    expect(module.get(ConfigService).getOrThrow<StudyOptions>('study')).toBe(options);
    expect(options).toMatchObject({
      databasePath: ':memory:',
      reconciliationMs: 50
    });
    await module.close();
  });
});
