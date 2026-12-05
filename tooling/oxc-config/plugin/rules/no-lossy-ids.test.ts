import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'rejects lossy numeric conversions of identifiers while allowing counts',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'no-lossy-ids', {
      'src/bad.ts': 'Number(item.id); parseInt(projectId, 10);',
      'src/good.ts': 'Number(count); Number(durationMs); function f(Number) { Number(item.id); }',
      'src/fixture.test.ts': 'Number(item.id); parseInt(projectId, 10);'
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable(
  'no-lossy-ids handles aliases and avoids unrelated bindings',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'no-lossy-ids', {
      'src/bad.ts': 'Number(item["id"]); parseFloat(source_id);',
      'src/good.ts': 'function f(JSON) { return JSON.parse(row.body) as Body; } Number(pageCount);'
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable('no-lossy-ids covers direct unsafe forms', async ({ assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'no-lossy-ids', {
    'src/bad.ts': 'Number.parseInt(row.id, 10);',
    'src/good.ts': 'Number.parseInt(row.duration, 10);'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test.unit.stable(
  'editing tokens and captured target identities stay lossless across native prompt and replay boundaries',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'no-lossy-ids', {
      'src/materials/unsafe.repository.ts': `
      Number(value.expectedVersionId);
      Number(value.baseVersionId);
      parseInt(target.documentId, 10);
    `,
      'src/materials/decoders/safe.decoder.ts': `
      String(value.expectedVersionId);
      String(value.baseVersionId);
      String(target.documentId);
      Number(excerpt.start);
      Number(excerpt.end);
    `
    });

    assert.strictEqual(diagnostics.length, 3, JSON.stringify(diagnostics));
    assert.ok(
      diagnostics.every(({ filename }) => filename.endsWith('/materials/unsafe.repository.ts'))
    );
  }
);

test.unit.stable(
  'annotation and historic source identities stay lossless while SQLite editor offsets become numbers',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'no-lossy-ids', {
      'src/materials/unsafe.repository.ts': `
      Number(value.annotationId);
      Number(value.target.range.versionId);
      Number(revision.source.currentDocumentId);
    `,
      'src/notes/offsets.repository.ts': `
      Number(row.range_start);
      Number(row.range_end);
      Number(processing.revision);
      String(value.target.range.documentId);
    `
    });

    assert.strictEqual(diagnostics.length, 3, JSON.stringify(diagnostics));
    assert.ok(
      diagnostics.every(({ filename }) => filename.endsWith('/materials/unsafe.repository.ts'))
    );
  }
);

test.unit.stable.for([
  [
    'deletion and retired receipt identities remain lossless while attempt counters are numeric',
    {
      'src/notes/deletion.repository.ts': `Number(row.note_id); parseInt(value.noteId, 10); Number(row.attempt);`,
      'src/materials/note-retirement.repository.ts': `Number(row.result_version_id);
 Number(row.proposed_version_id);
 String(row.base_version_id);
 String(value.requestId);
`
    },
    4
  ],
  [
    'Material cleanup members, original sources and retained candidate identities stay lossless',
    {
      'src/sources/material-deletion.repository.ts': `
      Number(candidate.source_id); parseInt(member.materialId, 10); Number(owner.deletion_id);
      Number(candidate.revision); Number(status.attempt); String(candidate.source_id); String(owner.deletion_id);
    `
    },
    3
  ],
  [
    'history candidates and exact attachment roots remain lossless across preview and SQL proofs',
    {
      'src/notes/material-history.repository.ts': `
      Number(attachment.documentId); parseInt(attachment.sourceId, 10); Number(member.version_id);

      String(attachment.documentId); String(attachment.sourceId); Number(policy.keepLatest); Number(state.attempt);

    `
    },
    3
  ],
  [
    'backup inventories keep exact content identities while bounded scope counts remain numeric',
    {
      'src/system/backup.repository.ts':
        'Number(row.material_id); parseInt(row.version_id, 10); Number(row.n); Number(scope.tombstones); String(row.document_id);',
      'src/notes/backup.repository.ts':
        'Number(row.note_id); String(row.request_id); Number(row.revision);'
    },
    3
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'no-lossy-ids', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test.unit.stable(
  'workspace project selections and membership identities stay lossless',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'no-lossy-ids',
      {
        'apps/client/src/pages/home/page.view.tsx': `Number(search.projectId);`,
        'apps/client/src/features/collections/collections-page.tsx': `parseInt(project.id, 10); Number(item.materialId);`,
        'apps/client/src/features/collections/identity.ts': `String(project.id); String(item.materialId); Number(pageCount);`
      },
      true
    );

    assert.strictEqual(diagnostics.length, 3, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => !filename.endsWith('/identity.ts')));
  }
);
