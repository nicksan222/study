import { eq, material_evidence_citations, material_evidence_inputs } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Materials, validateBackup } from '#server/features/materials/index';
import { createInTransaction } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'backup accepts retained material evidence and rejects a citation whose quote is absent',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const location = await databases();
    const context = new ServerContext(await location.open());
    const database = { store: context };

    try {
      const versionId = await Effect.runPromise(
        Effect.gen(function* () {
          const page = yield* transaction((tx) =>
            createInTransaction(tx, {
              createKey: 'material-backup-evidence',
              title: 'Evidence',
              document: deletionDocument('Retained evidence'),
              inputs: [],
              citations: []
            })
          );

          assert.ok(page.version);
          const input = { kind: 'page' as const, versionId: page.version.id };
          const materials = yield* Materials;
          const material = yield* materials.create({
            title: 'Retained material',
            content: { kind: 'flashcards', cards: [{ front: 'Front', back: 'Back' }] },
            inputs: [input],
            publish: false
          });

          yield* materials.setCitations({
            id: material.version.id,
            citations: [{ marker: 1n, input, anchor: { type: 'authored' }, quote: 'Retained' }]
          });

          return material.version.id;
        }).pipe(Effect.provide(Materials.layer), Effect.provideService(Database, database))
      );
      const validate = transaction(validateBackup).pipe(Effect.provideService(Database, database));

      await Effect.runPromise(validate);

      const input = context.db.orm
        .select({ id: material_evidence_inputs.id })
        .from(material_evidence_inputs)
        .where(eq(material_evidence_inputs.version_id, versionId))
        .get();

      assert.ok(input);
      context.db.orm
        .insert(material_evidence_citations)
        .values({
          version_id: versionId,
          marker: 2n,
          input_id: input.id,
          anchor: JSON.stringify({ type: 'authored' }),
          quote: 'Absent quotation'
        })
        .run();

      await expect(Effect.runPromise(validate)).rejects.toMatchObject({ kind: 'invalid_input' });
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
