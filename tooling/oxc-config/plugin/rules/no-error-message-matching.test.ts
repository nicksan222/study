import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('no-error-message-matching guards production and accepts safe alternatives', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'no-error-message-matching', {
    'src/bad.ts': "try { run(); } catch (error) { if (error.message.includes('busy')) retry(); }",
    'src/good.ts':
      "try { run(); } catch (error) { log(error.message); if (error.code === 'SQLITE_BUSY') retry(); }",
    'src/fixture.test.ts':
      "try { run(); } catch (error) { if (error.message.includes('busy')) retry(); }"
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('no-error-message-matching handles aliases and avoids unrelated bindings', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'no-error-message-matching', {
    'src/bad.ts': `try { run();
 } catch (error) { switch (error.message) { case 'missing': break;
 } if (/busy/.test(error.message)) retry();
 if ((error.message! satisfies string) === 'busy') retry();
 if ((<string>error.message).startsWith('busy')) retry();
 }`,
    'src/good.ts': `try { run();
} catch (error) { const x = error instanceof Known ? { message: error.message } : classify(error);
function nested(error) { if (error.message.includes('x')) run();
} }`
  });

  assert.strictEqual(diagnostics.length, 4, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
});

test('collection ambiguity and missing receipts branch on typed kinds', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'no-error-message-matching',
    {
      'packages/client/src/features/collections/unsafe.ts': `try { await create();
 } catch (error) { if (error.message === 'invalid_input') release();
 if (error.message.includes('not found')) close();
 }`,
      'packages/client/src/features/collections/safe.ts': `try { await create();
 } catch (error) { const kind = toStudyError(error).kind;
 if (kind === 'invalid_input') release();
 if (kind === 'not_found') close();
 }`
    },
    true
  );

  assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/unsafe.ts')));
});
