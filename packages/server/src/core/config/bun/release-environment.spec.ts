import { expect, test } from 'vite-plus/test';

import { withReleaseValues } from './release-environment.ts';

test('the process environment wins over set release values, and empty ones are left out', () => {
  expect(
    withReleaseValues(
      { STUDY_DROPBOX_APP_KEY: 'runtime-key', STUDY_DATABASE: ':memory:' },
      {
        STUDY_DROPBOX_APP_KEY: 'released-key',
        STUDY_ONEDRIVE_CLIENT_ID: 'released-client',
        STUDY_GOOGLE_CLIENT_ID: ''
      }
    )
  ).toEqual({
    STUDY_DROPBOX_APP_KEY: 'runtime-key',
    STUDY_ONEDRIVE_CLIENT_ID: 'released-client',
    STUDY_DATABASE: ':memory:'
  });
});

test('in source no release value is set', () => {
  expect(withReleaseValues({})).toEqual({});
});
