import type { TestEnvironment, test as publicTest } from '@study/testing';
// These public API checks are compiled, never executed.
import { test } from '@study/testing/vitest';

type PublicUnitContext = publicTest.unit.Context;

// @ts-expect-error flat classifications are unavailable
type FlatClassification = typeof publicTest.stable;

function flatClassificationType(value: FlatClassification): FlatClassification {
  return value;
}

void flatClassificationType;

function publicContract() {
  test.unit.stable('context inference', async ({ task, mock }) => {
    const name: string = task.name;
    const scopedMock: test.Mock = mock;

    mock('@study/ui', async (load) => ({ ...(await load()), fixtureValue: true }));
    void [name, scopedMock];
  });
  const context: PublicUnitContext = {} as PublicUnitContext;

  void context;
  test.unit.stable('options', { timeout: 1000, concurrent: true }, () => {});

  // @ts-expect-error callbacks are required
  test.unit.stable('missing callback');
  // @ts-expect-error invalid runner option type
  test.unit.stable('invalid timeout', { timeout: 'slow' }, () => {});
}

void publicContract;

function environmentContract(environment: TestEnvironment) {
  void environment;
}

void environmentContract;
