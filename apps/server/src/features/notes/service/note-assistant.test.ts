import { test } from '@study/testing';

import { Notes } from '#server/features/notes/index';

test.server.stable(
  'note chats are distinct, durable, excluded from global chats and scoped to a notebook',
  async ({ feature, expect }) => {
    const service = await (await feature(Notes.layer)).use(Notes);
    const a = await service.createNote({ title: 'Note A' });
    const b = await service.createNote({ title: 'Note B' });
    const first = await service.noteAssistant({ noteId: a.id });
    const repeated = await service.noteAssistant({ noteId: a.id });
    const second = await service.noteAssistant({ noteId: b.id });
    const global = await service.assistantNote();

    expect(repeated.id).toBe(first.id);
    expect(second.id).not.toBe(first.id);
    expect(global.id).not.toBe(first.id);
    expect((await service.assistantChats({ limit: 100 })).items.map((item) => item.id)).toEqual([
      global.id
    ]);
    await expect(service.noteAssistant({ noteId: first.id })).rejects.toBeDefined();
  }
);
