import { Db } from '@study/server/testing/seed';
import type { test } from '@study/testing';

/** A database path in its own scoped directory; nothing else lives beside it. */
export async function testDatabase({
  temporaryDirectory,
  onTestFinished
}: Pick<test.unit.Context, 'temporaryDirectory' | 'onTestFinished'>) {
  const directory = await temporaryDirectory();

  onTestFinished(() => directory[Symbol.asyncDispose]());

  const path = `${directory.path}/study.sqlite`;

  return { dir: directory.path, path, open: () => Db.open(path) };
}
