import { afterEach, expect, test } from 'vite-plus/test';

import {
  inheritedEnvironment,
  optionalEnvironment,
  requireEnvironment,
  setEnvironment
} from './index.ts';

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
      '  TURSO_PLATFORM_TOKEN: Turso Platform API token; remote tests of the Turso engine create and delete databases in its personal organization.'
    ].join('\n')
  );
});

test('an optional variable that is empty reads as unset', () => {
  Bun.env.STUDY_VOICE_REGRESSION_DIRECTORY = '';

  expect(optionalEnvironment('STUDY_VOICE_REGRESSION_DIRECTORY')).toBeUndefined();

  Bun.env.STUDY_VOICE_REGRESSION_DIRECTORY = '/wav';

  expect(optionalEnvironment('STUDY_VOICE_REGRESSION_DIRECTORY')).toBe('/wav');
});

test('setting a variable to undefined removes it', () => {
  setEnvironment('E2E_UPDATE', 'workflow/name');

  expect(optionalEnvironment('E2E_UPDATE')).toBe('workflow/name');

  setEnvironment('E2E_UPDATE', undefined);

  expect('E2E_UPDATE' in Bun.env).toBe(false);
});

test('a child environment inherits this process and applies overrides', () => {
  setEnvironment('CI', 'true');
  setEnvironment('E2E_UPDATE', 'workflow/name');

  const child = inheritedEnvironment({ CI: undefined, EXTRA_SETTING: 'on' });

  expect(child).toMatchObject({ E2E_UPDATE: 'workflow/name', EXTRA_SETTING: 'on' });
  expect('CI' in child).toBe(false);
  expect(Bun.env.CI).toBe('true');
});
