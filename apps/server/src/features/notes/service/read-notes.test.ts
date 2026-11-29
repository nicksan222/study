/** @file Exercises note list pagination via native HTTP RPC. */

import { test } from '@study/testing';

test.server.stable('note lists paginate within the selected scope', async ({ rpc, expect }) => {
  const project = await rpc.call('projects.createProject', { name: 'Test' });
  const first = await rpc.call('notes.createNote', { project: project.id, title: 'First' });
  const second = await rpc.call('notes.createNote', { project: project.id, title: 'Second' });
  const page = await rpc.call('notes.notes', { limit: 1 });

  expect(page.items.map((note) => note.id)).toEqual([second.id]);
  expect(page.next).toEqual({ updatedAt: second.updatedAt, id: second.id });
  const rest = await rpc.call('notes.notes', { limit: 1, before: page.next! });

  expect(rest.items.map((note) => note.id)).toEqual([first.id]);
  expect(rest.next).toBeNull();
  const global = await rpc.call('notes.createNote', { title: 'Projectless' });
  const scoped = await rpc.call('notes.notes', { limit: 1, project: project.id });

  expect(scoped.items.map((note) => note.id)).toEqual([second.id]);
  expect(
    (
      await rpc.call('notes.notes', {
        limit: 1,
        project: project.id,
        before: scoped.next!
      })
    ).items.map((note) => note.id)
  ).toEqual([first.id]);
  expect(
    (await rpc.call('notes.notes', { limit: 100, project: null })).items.map((note) => note.id)
  ).toEqual([global.id]);
  expect((await rpc.call('notes.notes', { limit: 1 })).items.map((note) => note.id)).toEqual([
    global.id
  ]);
});
