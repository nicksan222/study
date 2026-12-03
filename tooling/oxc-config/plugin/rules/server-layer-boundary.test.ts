import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable.for([
  [
    'RPC adapters delegate subscriptions instead of owning database capabilities',
    {
      'src/features/workflows/rpc.ts': `
      import { Database } from '#server/platform/database/database';
      import type { ServerContext } from '../../platform/database/context';
      import { Workflows } from './service';
    `,
      'src/features/workflows/service.ts': `
      import { databaseChanges } from '#server/platform/database/database';
    `
    },
    2
  ],
  [
    'feature roles enforce private stores and public cross-feature services',
    {
      'src/features/source/source.service.ts': `import '#server/features/project';
 import '#server/features/project/project.service';
 import './source.workflow';
`,
      'src/features/source/source.workflow.ts':
        "import './source.service'; import './source.store'; import '@study/db';",
      'src/features/source/source.rpc.ts':
        "import './source.service'; import './source.store'; import '@study/db';",
      'src/features/source/source.store.ts': "import './source.service';",
      'src/features/source/source.service.test.ts': "import './source.store'; import '@study/db';"
    },
    7
  ],
  [
    'feature boundaries inspect aliases and loaders without confusing shadowed require',
    {
      'src/features/source/source.workflow.ts': `const load = require;
load('#server/features/source/source.store');
function f(require: (x: string) => void) { require('#server/features/source/source.store');
} import('#server/features/source/source.store');`
    },
    2
  ],
  [
    'feature public indexes cannot expose stores and only stores own database access',
    {
      'src/features/source/index.ts':
        "export { SourceService } from './source.service'; export { SourceStore } from './source.store';",
      'src/features/source/source.service.ts':
        "import { db } from '@study/db'; import type { Db } from '@study/db';",
      'src/features/source/source.decoder.ts': "import '@study/db';",
      'src/features/source/source.store.ts': "import '@study/db';"
    },
    4
  ],
  [
    'feature public exports and adapters retain role boundaries',
    {
      'src/features/a/index.ts':
        "export { helper } from './helper'; export { AService } from './a.service';",
      'src/features/a/a.rpc.ts': "import './helper'; import './a.service';",
      'src/features/a/a.workflow.ts': "import type { Db } from '@study/db';"
    },
    3
  ],
  [
    'plain role filenames enforce the same boundaries as suffixed filenames',
    {
      'src/features/sources/store.ts': "import '@study/db'; import './service';",
      'src/features/sources/service.ts': "import './workflow'; import '@study/db';",
      'src/features/sources/workflow.ts': "import './store'; import './service';",
      'src/features/sources/rpc.ts': "import './store'; import './service';",
      'src/features/sources/index.ts':
        "export { Sources } from './service'; export { SourceStore } from './store';"
    },
    6
  ],
  [
    'FSRS has one platform adapter rather than feature-specific copies',
    {
      'src/platform/scheduling/fsrs.ts': "import { fsrs } from 'ts-fsrs';",
      'src/features/learning/srs.ts': "import { fsrs } from 'ts-fsrs';",
      'src/features/practice/store.ts': "import type { Card } from 'ts-fsrs';"
    },
    2
  ],
  [
    'preferences are private to settings, auth, and themes stores',
    {
      'src/features/settings/store.ts': "import { preferences } from '@study/db';",
      'src/features/auth/token.store.ts': "import { preferences as credentials } from '@study/db';",
      'src/features/themes/store/selection.ts':
        "import * as schema from '@study/db'; schema.preferences;",
      'src/features/learning/store.ts': "import { preferences as prefs } from '@study/db';",
      'src/features/materials/materials.store.ts': "import { preferences } from '@study/db';",
      'src/features/notes/store/query.ts':
        "import * as schema from '@study/db'; schema.preferences; schema['preferences'];",
      'src/features/sources/store.ts': `import * as schema from '@study/db';
 const tables = schema;
 const { ['preferences']: prefs } = tables;
`,
      'src/features/settings/service.ts': "import { preferences } from '@study/db';",
      'src/features/learning/store.test.ts': "import { preferences } from '@study/db';"
    },
    6
  ],
  [
    'preferences checks respect shadows, type imports, and unrelated tables',
    {
      'src/features/learning/store.ts': `import * as schema from '@study/db';
import type { preferences } from '@study/db';
schema.cards;
const { cards } = schema;
function f(schema: { preferences: string }) { const tables = schema;
tables.preferences;
const { preferences } = tables;
}`,
      'src/features/materials/store.ts':
        "import type * as schema from '@study/db'; type P = typeof schema.preferences;"
    },
    0
  ],
  [
    'runtime assembles feature workflows only through the dispatch and recovery registry',
    {
      'src/runtime/workflows.ts':
        "import { sourceIngestionHandlerLayer } from '#server/features/sources/workflow';",
      'src/runtime/native.ts':
        "import { sourceIngestionHandlerLayer } from '#server/features/sources/workflow';",
      'src/runtime/workers.ts':
        "import { sourceIngestionWorkflow } from '#server/features/sources/workflow';"
    },
    2
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'server-layer-boundary', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test.unit.stable(
  'real SQLite tests can inspect persistence and runtime while production adapters cannot',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/features/projects/rpc/create.test.ts':
        "import '@study/db'; import '#server/runtime/service'; import '#server/features/projects/store';",
      'src/features/projects/rpc/create.ts': "import '@study/db';"
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics[0].filename.endsWith('/rpc/create.ts'));
  }
);

test.unit.stable(
  'platform capabilities are valid service dependencies but private store type exports are not',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/features/sources/service.ts':
        "import { PublicationGuard } from '#server/platform/workflows/publication';",
      'src/features/materials/service.ts':
        "export type { SourceStore as MaterialsService } from './store';",
      'src/features/sources/nested/store.ts': "import '@study/db';"
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics[0].filename.endsWith('/features/materials/service.ts'));
  }
);

test.unit.stable(
  'cross-feature coordinators compose public participants while foreign stores stay private',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/features/notes/service/deletion.ts': `
      import { Materials } from '#server/features/materials/index';
      import { Workflows } from '#server/features/workflows/index';
      import { publicationAtomic, transaction } from '#server/platform/definitions/define-store';
      export const retire = input => transaction(tx => Materials.prepareNoteRetirement(tx, input));
      export const finish = publicationAtomic(tx => Workflows.retireCorrelations(tx, []));
    `,
      'src/features/materials/service/history.ts': `
      import { Sources } from '#server/features/sources/index';
      import { Notes } from '#server/features/notes/index';
      import { Learning } from '#server/features/learning/index';
      export const finish = tx => [Sources, Notes, Learning].map(owner => owner.scrub(tx));
    `,
      'src/runtime/backups.ts': `import { Materials } from '#server/features/materials/index';
import { Notes } from '#server/features/notes/index';`,
      'src/features/notes/service/private.ts': `
      import { MaterialVersionsStore } from '#server/features/materials/store/index';
      import { EvidenceStore } from '#server/features/materials/store/evidence';
      import { ExecutionStore } from '#server/features/workflows/store/index';
    `,
      'src/features/materials/service/private.ts': `
      import { NoteContextStore } from '#server/features/notes/store/index';
      import { SourceMaterialDeletionStore } from '#server/features/sources/store/material-deletion';
    `,
      'src/features/system/service/backup.ts': `import { SourceBackupStore } from '#server/features/sources/store/backup';`,
      'src/features/materials/index.ts': `
      export { Materials } from './service/index';
      export { MaterialVersionsStore } from './store/index';
    `,
      'src/features/sources/index.ts': `export { SourceMaterialDeletionStore } from './store/material-deletion';`
    });

    assert.strictEqual(diagnostics.length, 8, JSON.stringify(diagnostics));
    assert.ok(
      diagnostics.every(({ filename }) => /\/(?:private|backup|index)\.ts$/.test(filename)),
      JSON.stringify(diagnostics)
    );
  }
);

test.unit.stable(
  'runtime workflow composition cannot reach private workflow implementation helpers',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/runtime/workflows.ts': `import { registration } from '#server/features/notes/workflows/index';
import { prepareContext } from '#server/features/notes/workflows/internal/context';`,
      'src/features/notes/workflows/reply.ts': `import { prepareContext } from './internal/context';`
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics[0].filename.endsWith('/runtime/workflows.ts'));
  }
);
