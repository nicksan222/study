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
  Bun.env.STUDY_PROBE_URL = 'http://127.0.0.1/probe';

  expect(requireEnvironment('STUDY_VOICE_MODELS_DIR', 'STUDY_PROBE_URL')).toEqual({
    STUDY_VOICE_MODELS_DIR: '/models',
    STUDY_PROBE_URL: 'http://127.0.0.1/probe'
  });
});

test('missing and empty required variables are named with their descriptions', () => {
  delete Bun.env.STUDY_VOICE_MODELS_DIR;
  Bun.env.STUDY_PROBE_URL = '';

  expect(() => requireEnvironment('STUDY_VOICE_MODELS_DIR', 'STUDY_PROBE_URL')).toThrow(
    [
      'Missing environment variables:',
      '  STUDY_VOICE_MODELS_DIR: Directory of prepared speech model assets; run `bun run voice:fixtures` to fill it.',
      '  STUDY_PROBE_URL: Release smoke test: URL the packaged runtime probe requests.'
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
