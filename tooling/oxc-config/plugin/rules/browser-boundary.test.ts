import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('only the shared client host boundary can import native APIs', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'browser-boundary',
    {
      'packages/client/src/lib/host.ts':
        "import { invoke } from '@tauri-apps/api/core'; import { openUrl } from '@tauri-apps/plugin-opener';",
      'packages/client/src/pages/settings/updates.tsx':
        "import { isTauri } from '@tauri-apps/api/core';",
      'packages/client/src/lib/transport/client.ts':
        "export { invoke } from '@tauri-apps/api/core';",
      'packages/ui/src/native.ts': "import('@tauri-apps/plugin-opener');",
      'packages/theme/src/dynamic.ts': "const name = 'x'; import(name);",
      'packages/server/src/notes/notes.service.ts': "import { invoke } from '@tauri-apps/api/core';"
    },
    true
  );

  assert.strictEqual(diagnostics.length, 4, JSON.stringify(diagnostics));
  assert.ok(
    diagnostics.every(
      ({ filename }) => !/\/(?:lib\/host|notes\/notes\.service)\.ts$/.test(filename)
    ),
    JSON.stringify(diagnostics)
  );
});
