import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lanes, summarize } from './required-lanes';

const allPassed = () =>
  Object.fromEntries(Object.keys(lanes).map((lane) => [lane, { result: 'success' }]));

test.for(['success', 'failure', 'cancelled', 'skipped', 'missing'])(
  'the required gate handles a %s lane result without allowing an unsafe merge',
  (status, { assert: assertions }) => {
    const assert: UnitAssert = assertions;
    const results: Record<string, { result: string }> = allPassed();

    if (status === 'missing') delete results.browser;
    else results.browser = { result: status };

    const { summary, passed } = summarize(results);

    assert.equal(passed, status === 'success');
    assert.include(summary, '## 🏁 Study CI');
    assert.include(summary, `| 🌐 Browser journeys | `);
    assert.include(summary, ` ${status} |`);
  }
);

test('a lane the gate does not know about fails the gate', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;
  const { summary, passed } = summarize({ ...allPassed(), docs: { result: 'success' } });

  assert.isFalse(passed);
  assert.include(summary, '| docs | ❔ not listed in required-lanes.ts |');
});
