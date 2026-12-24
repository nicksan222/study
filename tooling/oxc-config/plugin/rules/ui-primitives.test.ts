import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('components define behavior and styles through UI SDK in their own folder', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const components = 'packages/ui/src/components/';
  const primitives = 'packages/ui/src/primitives/';
  const sdk = "export { Select } from '@ui-sdk/react/select';";
  const invalid = {
    // UI SDK outside a primitive or style file.
    [components + 'picker/picker.tsx']: sdk,
    ['packages/client/src/features/picker.tsx']: "import { select } from '@ui-sdk/core/select';",
    [components + 'button.tsx']: "const sdk = import('@ui-sdk/react/button');",
    // Files outside their folder or named after something else.
    [components + 'new-control.tsx']: 'export const value = 1;',
    [components + 'picker/helpers.ts']: 'export const value = 1;',
    [components + 'picker/parts/picker.tsx']: 'export const value = 1;',
    [primitives + 'focus.ts']: 'export const value = 1;',
    ['packages/client/src/features/picker.style.ts']: 'export const value = 1;',
    // Class names in markup, and the previous library.
    [components + 'plain/plain.tsx']: 'export const view = <i className="study-plain" />;',
    [components + 'chosen/chosen.tsx']:
      "export const view = (on: boolean) => <i className={cn(on && 'study-on')} />;",
    [components + 'menu-list/menu-list.primitive.ts']: "export * from '@base-ui/react/menu';",
    // Behavior written by hand or as React props instead of on UI SDK.
    [components + 'manual/manual.primitive.ts']: 'export const createManual = () => ({});',
    [primitives + 'hook.primitive.ts']:
      "import type { PrimitiveContext } from '@ui-sdk/core'; import { useState } from 'react';"
  };
  const valid = {
    [components + 'choice/choice.primitive.ts']: sdk,
    [components + 'choice/choice.style.ts']: "import { select } from '@ui-sdk/core/select';",
    [components + 'choice/choice.tsx']:
      "import { ICON } from './choice.style.ts'; export const view = <i className={ICON} />;",
    [components + 'choice/choice-option.tsx']: 'export const value = 1;',
    [components + 'choice/choice.test.tsx']: sdk,
    [primitives + 'focus.primitive.ts']: sdk,
    // Not migrated yet.
    [components + 'dialog.tsx']:
      'import \'@base-ui/react/dialog\'; export const view = <i className="study-dialog" />;',
    ['packages/client/src/features/view.tsx']: 'export const view = <i className="view" />;'
  };

  expect(await lintRulePaths({ assert }, 'ui-primitives', { ...invalid, ...valid })).toStrictEqual(
    Object.keys(invalid).sort()
  );
});
