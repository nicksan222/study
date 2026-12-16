import { afterEach, expect, test } from 'vite-plus/test';

import { optionalEnvironment, requireEnvironment } from './index.ts';

const saved = { ...Bun.env };

afterEach(() => {
  for (const name of Object.keys(Bun.env)) if (!(name in saved)) delete Bun.env[name];

  Object.assign(Bun.env, saved);
});

test('required variables come back typed by name', () => {
  Bun.env.STUDY_VOICE_MODELS_DIR = '/models';
  Bun.env.TURSO_PLATFORM_TOKEN = 'token';

  expect(requireEnvironment('STUDY_VOICE_MODELS_DIR', 'TURSO_PLATFORM_TOKEN')).toEqual({
    STUDY_VOICE_MODELS_DIR: '/models',
    TURSO_PLATFORM_TOKEN: 'token'
  });
});

test('missing and empty required variables are named with their descriptions', () => {
  delete Bun.env.STUDY_VOICE_MODELS_DIR;
  Bun.env.TURSO_PLATFORM_TOKEN = '';

  expect(() => requireEnvironment('STUDY_VOICE_MODELS_DIR', 'TURSO_PLATFORM_TOKEN')).toThrow(
    [
      'Missing environment variables:',
      '  STUDY_VOICE_MODELS_DIR: Directory of prepared speech model assets; run `bun run voice:fixtures` to fill it.',
      '  TURSO_PLATFORM_TOKEN: Turso Platform API token for exactly one organization; remote tests create and delete databases there.'
    ].join('\n')
  );
});

test('an optional variable that is empty reads as unset', () => {
  Bun.env.STUDY_VOICE_REGRESSION_DIRECTORY = '';

  expect(optionalEnvironment('STUDY_VOICE_REGRESSION_DIRECTORY')).toBeUndefined();

  Bun.env.STUDY_VOICE_REGRESSION_DIRECTORY = '/wav';

  expect(optionalEnvironment('STUDY_VOICE_REGRESSION_DIRECTORY')).toBe('/wav');
});
