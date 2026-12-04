import { createTestApp, OwnershipService } from '@study/server/testing';
import type { TestAppOptions } from '@study/server/testing';
import type { test } from '@study/testing';

type Lifetime = Pick<test.unit.Context, 'onTestFinished'>;

/** A running application server, closed when the test finishes. */
export async function testApplication({ onTestFinished }: Lifetime, options?: TestAppOptions) {
  const app = await createTestApp(options);

  onTestFinished(() => app.close());

  return app;
}

/** Holds the database owner lock for `path` until the test finishes. */
export async function databaseOwner({ onTestFinished }: Lifetime, path: string) {
  const owner = await new OwnershipService().acquire(path);

  onTestFinished(() => owner.release());

  return owner;
}
