import { noteIdSchema } from '@study/contracts';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(() => app.close());

test('a procedure that needs a ChatGPT account refuses without one', async () => {
  await expect(
    app.client.notes.mergeNotes({
      noteIds: [noteIdSchema.parse(1n), noteIdSchema.parse(2n)],
      intentKey: 'merge'
    })
  ).rejects.toMatchObject({ kind: 'auth' });
});
