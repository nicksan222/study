import type { FullConfig, Reporter, Suite, TestCase, TestRun } from 'playwright/types/testReporter';

/**
 * Deals journeys to shards in turn instead of Playwright's contiguous blocks. Neighbouring
 * journeys share a file and usually a cost, so contiguous blocks put every slow file in the same
 * shard; dealing them out keeps shards even, and adding shards keeps shortening the slowest one.
 * Journeys tagged `@long` are dealt first, so no shard collects several of them by chance.
 * Tests of a suite that runs in order, rather than in parallel, stay together in one shard.
 */
export default class InterleavedShards implements Reporter {
  preprocess({ config, suite, testRun }: { config: FullConfig; suite: Suite; testRun: TestRun }) {
    if (!config.shard) return Promise.resolve();

    const { current, total } = config.shard;
    const units = new Map<Suite | TestCase, TestCase[]>();

    testRun.skipSharding();

    for (const test of suite.allTests()) {
      const unit = orderedSuite(test, testRun) ?? test;

      units.set(unit, [...(units.get(unit) ?? []), test]);
    }

    const journeys = [...units.values()];
    const long = (tests: TestCase[]) => tests.some((test) => test.tags.includes('@long'));
    const dealt = [...journeys.filter(long), ...journeys.filter((tests) => !long(tests))];

    for (const [index, tests] of dealt.entries())
      if (index % total !== current - 1) for (const test of tests) testRun.exclude(test);

    return Promise.resolve();
  }

  printsToStdio() {
    return false;
  }
}

/** The outermost suite, up to the file, whose tests run in order in one worker. */
function orderedSuite(test: TestCase, testRun: TestRun) {
  let ordered: Suite | undefined;

  for (
    let parent: Suite | undefined = test.parent;
    parent && parent.type !== 'project';
    parent = parent.parent
  )
    if (testRun.mode(parent) !== 'parallel') ordered = parent;

  return ordered;
}
