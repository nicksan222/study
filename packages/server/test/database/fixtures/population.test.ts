import { SourcesService } from '../../../src/sources/sources.service.ts';
import { test } from '../database.fixture.ts';
import { populateNotes } from './populate-notes.ts';
import { populate } from './population.ts';

test('a failed workflow invalidates an otherwise populated library', async ({
  databases,
  expect
}) => {
  const path = (await databases()).dir + '/failed.db';

  await expect(
    populate(path, [
      populateNotes,
      async ({ app, settle }) => {
        await app.get(SourcesService).create({
          name: 'unsupported.wav',
          bytes: new TextEncoder().encode('RIFF0000WAVE'),
          projectId: null
        });
        await settle();
      }
    ])
  ).rejects.toMatchObject({ status: 'failed', cause: { name: 'unsupported' } });
});
