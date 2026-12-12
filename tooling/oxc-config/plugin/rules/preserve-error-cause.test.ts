import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('preserves the caught error when wrapping it in a production Error', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'preserve-error-cause', {
    'src/bad.ts': 'try { run(); } catch (error) { throw new Error(error.message); }',
    'src/good.ts': "try { run(); } catch (error) { throw new Error('failed', { cause: error }); }",
    'src/fixture.test.ts': 'try { run(); } catch (error) { throw new Error(error.message); }'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('preserve-error-cause handles aliases and avoids unrelated bindings', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'preserve-error-cause', {
    'src/bad.ts': `import { StudyError as Failure } from '@study/server/api';
 try { run();
 } catch (error) { throw new Failure('internal', error.message);
 }`,
    'src/good.ts': 'class Error {} try { run(); } catch (error) { throw new Error(error.message); }'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('preserve-error-cause covers direct unsafe forms', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'preserve-error-cause', {
    'src/bad.ts': "try { run(); } catch (cause) { throw new Error('operation failed'); }",
    'src/good.ts':
      "try { run(); } catch (cause) { if (!input.valid) throw new Error('input invalid'); throw cause; }"
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('preserve-error-cause checks the effective cause property', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'preserve-error-cause', {
    'src/computed-name.ts':
      "const cause = 'other'; try { run(); } catch (error) { throw new Error('failed', { [cause]: error }); }",
    'src/computed-overwrite.ts':
      "try { run(); } catch (error) { throw new Error('failed', { cause: error, [key]: null }); }",
    'src/spread-overwrite.ts':
      "try { run(); } catch (error) { throw new Error('failed', { cause: error, ...options }); }",
    'src/static-overwrite.ts':
      "try { run(); } catch (error) { throw new Error('failed', { cause: error, ['cause']: null }); }",
    'src/good.ts':
      "try { run(); } catch (error) { throw new Error('failed', { ...options, ['cause']: error }); }"
  });

  assert.deepStrictEqual(diagnostics.map(({ filename }) => filename.split('/src/')[1]).sort(), [
    'computed-name.ts',
    'computed-overwrite.ts',
    'spread-overwrite.ts',
    'static-overwrite.ts'
  ]);
});

test('canonical server API error wrappers retain the exact caught cause', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'preserve-error-cause', {
    'src/projects/bad.ts': `import * as errors from '../api/errors.ts';
        const { StudyError: Failure } = errors;
        try { work(); } catch (error) { throw new Failure('internal', 'failed'); }`,
    'src/projects/wrong-cause.ts': `import { StudyError } from '../api/errors.ts';
        const cause = new TypeError();
        try { work(); } catch (error) { throw new StudyError('internal', 'failed', { cause }); }`,
    'src/projects/good.ts': `import * as errors from '../api/errors.ts';
        try { work(); } catch (cause) { throw new errors.StudyError('internal', 'failed', { cause }); }
        export function shadow(errors: any) {
          try { work(); } catch (cause) { throw new errors.StudyError('internal', 'failed'); }
        }`,
    'src/projects/local.ts': `import { StudyError } from './errors.ts';
        try { work(); } catch (cause) { throw new StudyError('internal', 'failed'); }`
  });

  assert.deepStrictEqual(diagnostics.map(({ filename }) => filename.split('/src/')[1]).sort(), [
    'projects/bad.ts',
    'projects/wrong-cause.ts'
  ]);
});
