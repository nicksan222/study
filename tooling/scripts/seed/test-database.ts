import { Db } from '@study/server/testing/seed';
import type { UnitTestContext } from '@study/tooling/testing/unit';

/** A database path in its own scoped directory; nothing else lives beside it. */
export async function testDatabase({
  temporaryDirectory,
  onTestFinished
}: Pick<UnitTestContext, 'temporaryDirectory' | 'onTestFinished'>) {
  const directory = await temporaryDirectory();

  onTestFinished(() => directory[Symbol.asyncDispose]());

  const path = `${directory.path}/study.sqlite`;

  return { dir: directory.path, path, open: () => Db.open(path) };
}
