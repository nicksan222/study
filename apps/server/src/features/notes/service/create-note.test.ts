/** @file Exercises named note creation via native HTTP RPC. */

import { test } from '@study/testing';

test.server.stable(
  'creates a named note with a normalized user title in its project',
  async ({ rpc, expect }) => {
    const project = await rpc.call('projects.createProject', { name: 'Test' });
    const note = await rpc.call('notes.createNote', { project: project.id, title: ' First ' });

    expect(note).toMatchObject({
      title: 'First',
      titleSource: 'user',
      projectIds: [project.id]
    });
    expect(await rpc.call('notes.note', { id: note.id })).toEqual(note);
    await expect(
      rpc.call('notes.createNote', { project: project.id, title: ' ' })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
  }
);
