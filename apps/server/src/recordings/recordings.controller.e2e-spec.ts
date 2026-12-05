import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import { NotesService } from '../notes/notes.service.ts';

test('recording RPC preserves bigint counters and returns typed missing-recording failures', async () => {
  await using app = await createTestApp();
  const note = app.get(NotesService).create({ title: 'Lecture' });
  const recording = await app.client.recordings.create({ id: note.id });

  await app.client.recordings.append({ id: recording.id, samples: [-32768, 0, 32767] });
  await expect(app.client.recordings.get({ id: recording.id })).resolves.toMatchObject({
    noteId: note.id,
    samples: 3n
  });
  await expect(app.client.recordings.delete({ id: recording.id })).resolves.toBe(true);
  await expect(app.client.recordings.get({ id: recording.id })).rejects.toMatchObject({
    kind: 'not_found'
  });
});
