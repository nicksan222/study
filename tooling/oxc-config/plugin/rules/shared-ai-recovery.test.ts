import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const client = 'packages/client/src';

const component = `${client}/features/example/example.tsx`;

const failures = (names: string) =>
  `import { ${names} } from '#client/lib/ai-failure.tsx'; declare const kind: string;`;

const readiness = `import { useAiReadiness } from '#client/lib/ai-readiness.ts';`;

const dialog = `import { openAiSettings } from '#client/lib/ai-settings-dialog.ts'; openAiSettings();`;

const rejected: Record<string, string> = {
  'an import of the dialog': dialog,
  'a namespace import of the dialog': `import * as settings from '../../lib/ai-settings-dialog'; settings.openAiSettings();`,
  'a re-export of the dialog': `export { openAiSettings } from '#client/lib/ai-settings-dialog.ts';`,
  'a complete re-export of the dialog': `export * from '#client/lib/ai-settings-dialog.ts';`,
  'a dynamic import of the dialog': `void import('#client/lib/ai-settings-dialog.ts');`,
  'a test for setup': `declare const state: string; export const blocked = state === 'setup';`,
  'a reversed test for setup': `declare const state: string; export const open = 'setup' !== state;`,
  'a lookup in the copy map': `${failures('aiFailures')} export const cause = aiFailures[kind];`,
  'a lookup through an alias': `${failures('aiFailures as copy')} export const cause = copy[kind];`,
  'a lookup through a cast': `${failures('aiFailures')} export const cause = (aiFailures as Record<string, string>)[kind];`,
  'a membership test': `${failures('aiFailures')} export const known = kind in aiFailures;`,
  'a reassigned copy map': `${failures('aiFailures')} export const causes: Record<string, string> = aiFailures;`,
  'a cause without a way out': `${failures('aiFailureMessage')} export const View = () => <p>{aiFailureMessage(kind)}</p>;`,
  'a refusal without a way out': `${failures('providerRefusal')} export const View = () => <p>{providerRefusal(null)}</p>;`,
  'readiness without its notice': `${readiness} export const View = () => <button disabled={useAiReadiness('tiny') !== 'ready'} />;`
};

const allowed: Record<string, [path: string, source: string]> = {
  'a cause beside its way out': [
    component,
    `${failures('aiFailureMessage, AiFailureActions')} export const View = () => <p>{aiFailureMessage(kind)}<AiFailureActions kind={kind} /></p>;`
  ],
  'readiness beside its notice': [
    component,
    `${readiness} import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx'; export const View = () => <AiReadinessNotice tier="tiny" state={useAiReadiness('tiny')} />;`
  ],
  'a wider copy map': [
    component,
    `${failures('aiFailures')} export const causes = { ...aiFailures, not_found: 'PageMissing' };`
  ],
  'a fixed name': [
    component,
    `${failures('aiFailures')} export const causes = [aiFailures.transient, aiFailures['auth']];`
  ],
  'the type of the copy map': [
    component,
    `import type { aiFailures } from '#client/lib/ai-failure.tsx'; export type Cause = keyof typeof aiFailures;`
  ],
  'an unrelated map of the same name': [
    component,
    `declare const kind: string; const aiFailures: Record<string, string> = {}; export const cause = aiFailures[kind];`
  ],
  'hooks that leave presentation to their caller': [
    `${client}/features/example/example.queries.ts`,
    `${failures('providerRefusal')} ${readiness} export const useExample = () => [useAiReadiness('tiny'), providerRefusal(null)];`
  ],
  'the shared recovery itself': [`${client}/lib/ai-failure.tsx`, dialog],
  'the shell that hosts the dialog': [`${client}/app/shell/shell.tsx`, dialog],
  'a test of the dialog': [`${client}/features/example/example.test.tsx`, dialog],
  'the settings page': [
    `${client}/pages/settings/example.tsx`,
    `declare const state: string; export const blocked = state === 'setup';`
  ]
};

for (const [name, source] of Object.entries(rejected))
  test(`rejects ${name}`, async ({ assert: assertions }) => {
    const assert: UnitAssert = assertions;
    const diagnostics = await lintRule(
      { assert },
      'shared-ai-recovery',
      { [component]: source },
      true
    );

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  });

for (const [name, [path, source]] of Object.entries(allowed))
  test(`allows ${name}`, async ({ assert: assertions }) => {
    const assert: UnitAssert = assertions;
    const diagnostics = await lintRule({ assert }, 'shared-ai-recovery', { [path]: source }, true);

    assert.deepStrictEqual(diagnostics, []);
  });
