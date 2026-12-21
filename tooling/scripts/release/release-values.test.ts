import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { releaseValues } from './release-values';

test('a release carries the listed variables the build sets', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;
  const build: Record<string, string> = {
    STUDY_DROPBOX_APP_KEY: 'app-key',
    STUDY_GOOGLE_CLIENT_ID: '',
    STUDY_UPDATE_PUBLIC_KEY: 'unlisted'
  };

  assert.deepEqual(
    releaseValues(
      { STUDY_DROPBOX_APP_KEY: '', STUDY_GOOGLE_CLIENT_ID: '', STUDY_ONEDRIVE_CLIENT_ID: '' },
      (name) => build[name]
    ),
    { STUDY_DROPBOX_APP_KEY: 'app-key' }
  );
});
