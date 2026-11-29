/** @file Verifies the retained source and processing request for a Markdown import. */

import { sql } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { createImportedInTransaction, decodeImportedMarkdown } from './import.ts';
import { Sources } from './index.ts';

test.server.stable(
  'Markdown import decodes the note and retains its original with a processing request',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const services = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const bytes = new TextEncoder().encode('# Field notes\n\nCollected today.');
          const document = decodeImportedMarkdown(bytes);

          expect(document.blocks.map(({ kind, text }) => [kind, text])).toEqual([
            ['heading', 'Field notes'],
            ['paragraph', 'Collected today.']
          ]);

          const source = yield* transaction((tx) =>
            createImportedInTransaction(tx, { name: 'field-notes.md', bytes, projectId: null })
          );
          const sources = yield* Sources;
          const state = yield* sources.sourceProcessing(source.id);

          expect((yield* sources.source(source.id)).origin).toBe('import');
          expect(
            (yield* sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
          ).toStrictEqual(bytes);
          expect(state.requestId).toBeTruthy();
          expect(
            context.db.orm.get(
              sql`SELECT type FROM workflow_events WHERE correlation_id=${state.requestId}`
            )?.type
          ).toBe('SourceProcessingRequested');
        }).pipe(Effect.provide(services))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
