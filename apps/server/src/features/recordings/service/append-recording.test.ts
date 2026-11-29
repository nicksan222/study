/** @file Verifies recording mutations and reads over the native HTTP endpoint. */

import { test } from '@study/testing';

test.server.stable(
  'recording reads and pagination reflect appended samples across reopen',
  async ({ rpc: { call, reopen }, expect }) => {
    const note = await call('notes.createNote', { title: 'Recording session' });
    const original = await call('recordings.createRecording', { id: note.id });
    const second = await call('recordings.createRecording', { id: note.id });
    const input = { id: original.id };

    expect(original.samples).toBe(0n);
    await call('recordings.appendRecording', { ...input, samples: [-32768, 0, 32767] });
    await call('recordings.appendRecording', { ...input, samples: [260, -260] });

    await reopen();

    const updated = await call('recordings.recording', input);
    const firstPage = await call('recordings.recordings', { limit: 1 });

    expect(updated).toMatchObject({ id: original.id, noteId: note.id, samples: 5n });
    expect(firstPage.items.map(({ id }) => id)).toEqual([second.id]);
    expect(firstPage.next).toBe(second.id);
    expect(await call('recordings.recordings', { limit: 1, before: second.id })).toEqual({
      items: [updated],
      next: null
    });
    expect(await call('recordings.deleteRecording', input)).toBe(true);
    expect(await call('recordings.deleteRecording', input)).toBe(false);
    await expect(call('recordings.recording', input)).rejects.toMatchObject({ kind: 'not_found' });
  }
);
