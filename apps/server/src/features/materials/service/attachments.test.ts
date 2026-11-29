import type { MaterialContentInput } from '@study/contracts';
import { test } from '@study/testing';

const content = {
  kind: 'flashcards',
  cards: [{ front: 'flowchart TD\nA-->B', back: 'Answer' }]
} satisfies MaterialContentInput;

async function shareMaterial(rpc: test.server.Context['rpc']) {
  const material = await rpc.call('materials.create', { title: 'Library', content });
  const first = await rpc.call('notes.createNote', { title: 'First' });
  const second = await rpc.call('notes.createNote', { title: 'Second' });

  for (const { id: noteId } of [first, second])
    await rpc.call('materials.attach', { noteId, materialId: material.id });

  return { material, first, second };
}

test.server.stable(
  'an uncollected material can be shared by two notes',
  async ({ rpc, expect }) => {
    const { material, first, second } = await shareMaterial(rpc);

    for (const { id: noteId } of [first, second]) {
      const library = await rpc.call('materials.materials', { noteId, limit: 10, archived: false });

      expect(library.items.map(({ id }) => id)).toEqual([material.id]);
    }
  }
);

test.server.stable(
  'detaching a material affects only the selected note',
  async ({ rpc, expect }) => {
    const { material, first, second } = await shareMaterial(rpc);

    await rpc.call('materials.detach', { noteId: first.id, materialId: material.id });

    expect(
      (await rpc.call('materials.materials', { noteId: first.id, limit: 10, archived: false }))
        .items
    ).toEqual([]);
    expect(
      (
        await rpc.call('materials.materials', { noteId: second.id, limit: 10, archived: false })
      ).items.map(({ id }) => id)
    ).toEqual([material.id]);
  }
);

test.server.stable(
  'deleting the last attached note preserves the material after reopen',
  async ({ rpc, expect }) => {
    const saved = await rpc.call('materials.create', { title: 'Library', content });
    const note = await rpc.call('notes.createNote', { title: 'Retired' });

    await rpc.call('materials.attach', { noteId: note.id, materialId: saved.id });
    await rpc.call('notes.deleteNote', { id: note.id });
    await rpc.reopen();

    const reopened = await rpc.call('materials.material', { id: saved.id });

    await expect(rpc.call('notes.note', { id: note.id })).rejects.toMatchObject({
      kind: 'not_found'
    });

    expect(reopened.version.id).toBe(saved.version.id);
    expect(reopened.version.content).toStrictEqual(saved.version.content);
    expect(
      (await rpc.call('materials.materials', { limit: 10, archived: false })).items.map(
        ({ id }) => id
      )
    ).toEqual([saved.id]);
  }
);
