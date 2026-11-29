/** @file Verifies backup policy against note captures stored in real SQLite. */

import { transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Notes, validateBackup } from '#server/features/notes/index';

test.server.stable(
  'note backup checks whether a capture was retired when required',
  async ({ rpc, server, expect }) => {
    const note = await rpc.runPromise(rpc.client['notes.createNote']({ title: 'Study' }));

    await rpc.runPromise(
      rpc.client['notes.postMessage']({ noteId: note.id, text: 'Study this', requestReply: false })
    );

    await server.run(
      Effect.gen(function* () {
        const notes = yield* Notes;

        yield* notes.captureNoteContext({
          noteId: note.id,
          intentKey: 'backup-capture',
          instruction: 'Prepare notes',
          preferences: {}
        });
      })
    );

    expect(await server.run(transaction(validateBackup))).toBe(true);
    await expect(server.run(transaction((tx) => validateBackup(tx, true)))).rejects.toMatchObject({
      kind: 'invalid_input',
      message: 'Backup contains actionable note capture'
    });
  }
);
