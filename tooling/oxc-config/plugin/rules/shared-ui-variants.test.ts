import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('shared UI components reject local style props but native wrappers and type imports remain legal', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'shared-ui-variants',
    {
      'packages/client/src/example.tsx': `import { Button as Control } from "@study/ui";
import { Shell } from "@study/ui";
import * as UI from "@study/ui";
export const view = <div className="layout"><Control className="p-2" /><Shell.Header style={{ color: "red" }} /><UI.Button {...{ className: "p-2" }} /></div>;`
    },
    true
  );
  const violations = diagnostics.filter(({ code }) => code.includes('shared-ui-variants'));

  assert.strictEqual(violations.length, 3, JSON.stringify(diagnostics));
});

test('computed literal style props cannot bypass shared UI variants', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'shared-ui-variants',
    {
      'packages/client/src/example.tsx': `import { Button } from '@study/ui'; export const view = <Button {...{ ['style']: {} }} />;`
    },
    true
  );

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
});
