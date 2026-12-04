import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'requires persisted JSON to be schema-decoded before use',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'decode-persisted-json', {
      'src/bad.ts': 'const body = JSON.parse(row.body) as ArtifactBody;',
      'src/good.ts':
        'const body = bodySchema.parse(JSON.parse(row.body)); const raw: unknown = JSON.parse(text);',
      'src/fixture.test.ts': 'const body = JSON.parse(row.body) as ArtifactBody;'
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable(
  'decode-persisted-json handles aliases and avoids unrelated bindings',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'decode-persisted-json', {
      'src/bad.ts': 'const domain = JSON.parse(value) as Body;',
      'src/good.ts':
        'function f(JSON) { return JSON.parse(value) as Body; } const value = bodySchema.parse(JSON.parse(row.body));'
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable(
  'decode-persisted-json covers direct unsafe forms',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'decode-persisted-json', {
      'src/bad.ts': 'const domain: Body = JSON.parse(row.body);',
      'src/good.ts': 'const raw: unknown = JSON.parse(row.body);'
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable.for([
  [
    'rich block persistence uses the canonical codec instead of a public type assertion',
    {
      'src/materials/materials.repository.ts': `
      import { decodeBlockContent } from '@study/contracts';
      import type { BlockContent } from '@study/contracts';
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
      import { runSelectionContextSchema } from '@study/contracts';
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
      'src/materials/citations.repository.ts': `
      import type { z } from 'zod';
      import { documentTextRangeSchema } from '@study/contracts';
      const target = documentTextRangeSchema.parse(JSON.parse(row.target));
      const unsafe = JSON.parse(row.target) as z.infer<typeof documentTextRangeSchema>;
    `,
      'src/materials/generation.repository.ts': `
      import type { z } from 'zod';
      import { transformReportSchema } from '@study/contracts';
      const report = transformReportSchema.parse(JSON.parse(row.result_metadata));
      const unsafe: z.infer<typeof transformReportSchema> = JSON.parse(row.result_metadata);
    `
    },
    2
  ],
  [
    'annotation history and assessment payloads require canonical schema decoding',
    {
      'src/materials/annotations.repository.ts': `
      import type { z } from 'zod';
      import { annotationRevisionSchema } from '@study/contracts';
      const revision = annotationRevisionSchema.parse(JSON.parse(row.payload));
      const unchecked = JSON.parse(row.payload) as z.infer<typeof annotationRevisionSchema>;
    `,
      'src/materials/citation-support.repository.ts': `
      import type { z } from 'zod';
      import { citationAssessmentSchema } from '@study/contracts';
      const assessment = citationAssessmentSchema.parse(JSON.parse(row.payload));
      const unchecked: z.infer<typeof citationAssessmentSchema> = JSON.parse(row.payload);
    `
    },
    2
  ],
  [
    'retirement intents and workflow attempt metadata require codecs at typed read boundaries',
    {
      'src/materials/note-retirement.repository.ts': `
      import type { z } from 'zod';
      import { keepProposalSchema } from '@study/contracts';
      const safe = keepProposalSchema.parse(JSON.parse(row.intent));
      const unsafe = JSON.parse(row.intent) as z.infer<typeof keepProposalSchema>;
    `,
      'src/workflows/workflows.repository.ts': `const unsafe: ExecutionMetadata = JSON.parse(row.payload);`
    },
    2
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'decode-persisted-json', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
