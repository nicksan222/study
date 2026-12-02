import { plainBlock } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers note and message pagination, immutable versions, attachment ownership       │
 * │ and snapshots, reply and title context limits, outbox rollback, thread isolation,        │
 * │ validation, and explicit or mention-triggered replies.                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises pagination, ownership fences, captured context, and atomic outbox behavior.  │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { eq } from '@study/db';
import { workflow_executions } from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Notes } from '#server/features/notes/service/index';
import { Pages } from '#server/features/pages/index';
import { withTestPublication } from '#testing/publication';

const meta = {
  language: null,
  originalFormat: 'text',
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

test.server.stable(
  'sidebar summaries count distinct attached generated documents and report durable work',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(Layer.merge(Notes.layer, Pages.layer));
    const { orm } = host.context.db;
    const notes = await host.use(Notes);
    const library = await host.use(Pages);
    const summary = async () => (await notes.noteSummaries({})).items[0];
    const note = await notes.createNote({ title: 'Study' });
    const document = { blocks: [plainBlock('paragraph', 'Notes', { type: 'authored' })], meta };

    await library.create({
      createKey: crypto.randomUUID(),
      title: 'Manual',
      document,
      noteId: note.id,
      inputs: [],
      citations: []
    });
    assert.strictEqual((await summary())?.generatedPageCount, 0n);
    await host.run(
      Pages.use((pages) =>
        withTestPublication(
          host.context,
          pages
            .createGenerated({
              requestId: 'sidebar-generated',
              title: 'Generated',
              document: {
                ...document,
                blocks: [plainBlock('paragraph', 'Generated', { type: 'authored' })]
              },
              inputs: [],
              citations: [],
              operation: 'generate',
              instruction: 'Generate',
              language: null,
              noteId: note.id
            })
            .pipe(Effect.asVoid)
        )
      )
    );
    const generated = (
      await library.pages({ noteId: note.id, limit: 10, archived: false })
    ).items.find((item) => item.title === 'Generated');

    assert.ok(generated);
    expect(await summary()).toStrictEqual({
      id: note.id,
      generatedPageCount: 1n,
      running: false,
      activity: 'idle',
      excerpt: null
    });
    await library.archive({ id: generated.id, archived: true });
    assert.strictEqual((await summary())?.generatedPageCount, 0n);
    const noteMessage = await notes.postMessage({
      noteId: note.id,
      text: 'Question',
      requestReply: false
    });

    assert.strictEqual((await summary())?.excerpt, 'Question');
    await notes.saveBody({
      noteId: note.id,
      text: '# Study\n\n| a | b |\n\n- **Glycolysis** splits [glucose](https://example.com).',
      expectedVersionId: null
    });
    assert.strictEqual((await summary())?.excerpt, 'Glycolysis splits glucose.');
    const request = await notes.requestReply({ noteId: note.id });

    orm
      .insert(workflow_executions)
      .values({
        execution_id: 'sidebar-test',
        workflow_tag: 'test',
        version: 1,
        payload: JSON.stringify({ event: { correlationId: request.requestId } }),
        status: 'running',
        created_at: noteMessage.createdAt,
        updated_at: noteMessage.createdAt
      })
      .run();
    assert.ok((await summary())?.activity === 'answering');
    orm
      .update(workflow_executions)
      .set({ status: 'completed' })
      .where(eq(workflow_executions.execution_id, 'sidebar-test'))
      .run();
    assert.ok((await summary())?.running === false);
  }
);
