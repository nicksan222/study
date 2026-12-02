import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'only the shared client host boundary can import native APIs',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'browser-boundary',
      {
        'apps/client/src/lib/host.ts':
          "import { invoke } from '@tauri-apps/api/core'; import { openUrl } from '@tauri-apps/plugin-opener';",
        'apps/client/src/pages/settings/updates.tsx':
          "import { isTauri } from '@tauri-apps/api/core';",
        'apps/client/src/lib/study-client/client.ts':
          "export { invoke } from '@tauri-apps/api/core';",
        'packages/ui/src/native.ts': "import('@tauri-apps/plugin-opener');",
        'packages/contracts/src/dynamic.ts': "const name = 'x'; import(name);",
        'apps/server/src/client/index.ts': "import { invoke } from '@tauri-apps/api/core';",
        'apps/server/src/features/notes/service/native.ts':
          "import { invoke } from '@tauri-apps/api/core';"
      },
      true
    );

    assert.strictEqual(diagnostics.length, 5, JSON.stringify(diagnostics));
    assert.ok(
      diagnostics.every(({ filename }) => !/\/(?:lib\/host|service\/native)\.ts$/.test(filename)),
      JSON.stringify(diagnostics)
    );
  }
);
