import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('requires persisted JSON to be schema-decoded before use', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'decode-persisted-json', {
    'src/bad.ts': 'const body = JSON.parse(row.body) as ArtifactBody;',
    'src/good.ts':
      'const body = bodySchema.parse(JSON.parse(row.body)); const raw: unknown = JSON.parse(text);',
    'src/fixture.test.ts': 'const body = JSON.parse(row.body) as ArtifactBody;'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('decode-persisted-json handles aliases and avoids unrelated bindings', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'decode-persisted-json', {
    'src/bad.ts': 'const domain = JSON.parse(value) as Body;',
    'src/good.ts':
      'function f(JSON) { return JSON.parse(value) as Body; } const value = bodySchema.parse(JSON.parse(row.body));'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('decode-persisted-json covers direct unsafe forms', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'decode-persisted-json', {
    'src/bad.ts': 'const domain: Body = JSON.parse(row.body);',
    'src/good.ts': 'const raw: unknown = JSON.parse(row.body);'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test.for([
  [
    'rich block persistence uses the canonical codec instead of a public type assertion',
    {
      'src/sources/sources.repository.ts': `
      import { decodeBlockContent } from '@study/server/api';
      import type { BlockContent } from '@study/server/api';
      const safe = decodeBlockContent(row.content);
      const asserted = JSON.parse(row.content) as BlockContent;
      const assigned: BlockContent = JSON.parse(row.content);
    `
    },
    2
  ],
  [
    'captured preferences and context use canonical schema codecs at persistence reads',
    {
      'src/notes/notes.repository.ts': `
      import { runPreferencesSchema, runSelectionContextSchema } from './entities/note-context.entity.ts';
      import type { z } from 'zod';
      const snapshot = runSelectionContextSchema.parse(JSON.parse(row.snapshot));
      const asserted = JSON.parse(row.snapshot) as z.infer<typeof runSelectionContextSchema>;
      const preferences: z.infer<typeof runPreferencesSchema> = JSON.parse(row.preferences);
    `
    },
    2
  ],
  [
    'durable citation targets and transform reports use canonical codecs instead of unchecked casts',
    {
      'src/pages/content/page-content.repository.ts': `
      import type { z } from 'zod';
      import { citationSchema } from '../entities/page.entity.ts';
      const target = citationSchema.shape.target.parse(JSON.parse(row.target));
      const unsafe = JSON.parse(row.target) as z.infer<typeof citationSchema.shape.target>;
    `,
      'src/pages/transforms/page-transforms.repository.ts': `
      import type { z } from 'zod';
      import { transformReportSchema } from '../entities/page-transform.entity.ts';
      const report = transformReportSchema.parse(JSON.parse(row.result_metadata));
      const unsafe: z.infer<typeof transformReportSchema> = JSON.parse(row.result_metadata);
    `
    },
    2
  ],
  [
    'annotation history and assessment payloads require canonical schema decoding',
    {
      'src/pages/pages.repository.ts': `
      import type { z } from 'zod';
      import { annotationSchema, assessmentSchema } from './entities/page-evidence.entity.ts';
      const annotation = annotationSchema.parse(JSON.parse(annotationRow.payload));
      const assessment = assessmentSchema.parse(JSON.parse(assessmentRow.payload));
      const uncheckedAnnotation = JSON.parse(annotationRow.payload) as z.infer<typeof annotationSchema>;
      const uncheckedAssessment: z.infer<typeof assessmentSchema> = JSON.parse(assessmentRow.payload);
    `
    },
    2
  ],
  [
    'proposal intents and workflow attempt metadata require codecs at typed read boundaries',
    {
      'src/pages/transforms/page-proposals.repository.ts': `
      import type { z } from 'zod';
      import { keepProposalSchema } from '../dto/apply-proposal.dto.ts';
      const safe = keepProposalSchema.parse(JSON.parse(row.intent));
      const unsafe = JSON.parse(row.intent) as z.infer<typeof keepProposalSchema>;
    `,
      'src/workflows/workflows.repository.ts': `const unsafe: ExecutionMetadata = JSON.parse(row.payload);`
    },
    2
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'decode-persisted-json', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
