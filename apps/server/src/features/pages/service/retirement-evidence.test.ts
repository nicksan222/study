/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Body retirement preserves honest annotation metadata and protects exact retained   │
 * │ evidence.                                                                                │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies deletion and retirement scrub retained annotation and judgment rows atomically│
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Pages } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';
import { createPage } from '#testing/page-document';
import { seedAnnotation, seedAssessment } from '#testing/page-evidence';
import { pageTransformFixture } from '#testing/page-transform';

test.server.stable(
  'entity deletion scrubs owned metadata and annotation history atomically across reopen',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const saved = await f.run(
        Effect.gen(function* () {
          const docs = yield* Pages;
          const page = yield* createPage(
            { assert },
            'PRIVATE_TITLE',
            deletionDocument('First body')
          );

          assert.ok(page.version);
          yield* docs.updateMetadata({
            id: page.id,
            title: page.title,
            expectedTitle: page.title,
            description: 'PRIVATE_DESCRIPTION',
            expectedDescription: null
          });
          const annotationId = seedAnnotation(f.context.db, page.version, 'PRIVATE_ANNOTATION');

          yield* docs.save({
            pageId: page.id,
            expectedVersionId: page.version.id,
            key: 'new-version',
            document: deletionDocument('Current body')
          });
          const history = { pageId: page.id, keepLatest: 1 };
          const preview = yield* docs.previewHistory(history);

          yield* docs.retireHistory({ ...history, token: preview.token });
          assert.strictEqual(
            f.context.db.orm.get(sql`SELECT count(*) n FROM page_annotation_revisions`)?.n,
            1n
          );
          const deletion = yield* docs.previewDeletion({ id: page.id });

          f.context.db.exec(
            "CREATE TRIGGER reject_annotation_cleanup BEFORE DELETE ON page_annotation_revisions BEGIN SELECT RAISE(ABORT,'injected cleanup failure'); END"
          );
          yield* Effect.flip(docs.delete({ pageId: page.id, token: deletion.token }));
          assert.strictEqual((yield* docs.page({ id: page.id })).title, 'PRIVATE_TITLE');
          assert.strictEqual(
            f.context.db.orm.get(sql`SELECT count(*) n FROM page_deletions`)?.n,
            0n
          );
          f.context.db.exec('DROP TRIGGER reject_annotation_cleanup');
          yield* docs.delete({ pageId: page.id, token: deletion.token });

          return {
            pageId: page.id,
            versionId: page.version.id,
            annotationId
          };
        })
      );

      await f.reopen();
      const row = f.context.db.orm.get(
        sql`SELECT title,description FROM pages WHERE id=${saved.pageId}`
      );

      assert.strictEqual(row?.title, '-');
      assert.strictEqual(row?.description, null);
      assert.strictEqual(
        f.context.db.orm.get(sql`SELECT count(*) n FROM page_annotation_revisions`)?.n,
        0n
      );
      assert.ok(
        f.context.db.orm.get(sql`SELECT id FROM page_annotations WHERE id=${saved.annotationId}`)
      );
      assert.ok(
        f.context.db.orm.get(sql`SELECT id FROM page_versions WHERE id=${saved.versionId}`)
      );
      expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
    } finally {
      await f.close();
    }
  }
);

for (const mode of ['delete', 'prune'] as const)
  test.server.stable(
    `${mode} removes claim-owned judgments atomically while unrelated exact assessments remain`,
    async ({ databases, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;

      const f = await pageTransformFixture(databases);

      try {
        const saved = await f.run(
          Effect.gen(function* () {
            const docs = yield* Pages;
            const evidence = yield* createPage(
              { assert },
              'Evidence',
              deletionDocument('Evidence passage')
            );
            const input = { kind: 'page' as const, versionId: evidence.version.id };
            const evidenceRange = {
              blockId: evidence.version.document.blocks[0]!.id,
              start: 0,
              end: 8
            };
            const claims = [];

            for (const note of ['Removed judgment', 'Retained judgment']) {
              const claim = yield* docs.create({
                createKey: crypto.randomUUID(),
                title: 'Claim',
                document: deletionDocument('Claim text [1]'),
                inputs: [input],
                citations: [
                  {
                    marker: 1,
                    input,
                    anchor: { type: 'authored' },
                    target: evidenceRange,
                    quote: 'Evidence'
                  }
                ]
              });

              assert.ok(claim.version);
              seedAssessment(f.context.db, claim.version, note);
              claims.push({ ...claim, version: claim.version });
            }

            const removed = claims[0]!;

            if (mode === 'prune')
              yield* docs.save({
                pageId: removed.id,
                expectedVersionId: removed.version.id,
                key: 'advance',
                document: deletionDocument('Current claim')
              });

            return { removed, kept: claims[1]! };
          })
        );
        const retire = () =>
          f.run(
            Effect.gen(function* () {
              const docs = yield* Pages;

              if (mode === 'delete') {
                const preview = yield* docs.previewDeletion({ id: saved.removed.id });

                yield* docs.delete({ pageId: saved.removed.id, token: preview.token });
              } else {
                const scope = { pageId: saved.removed.id, keepLatest: 1 };
                const preview = yield* docs.previewHistory(scope);

                yield* docs.retireHistory({ ...scope, token: preview.token });
              }
            })
          );

        f.context.db.exec(
          "CREATE TRIGGER reject_retirement BEFORE DELETE ON blocks BEGIN SELECT RAISE(ABORT,'injected'); END"
        );
        await expect(retire()).rejects.toSatisfy(() => true);
        assert.strictEqual(
          f.context.db.orm.select().from(s.page_citation_assessments).all().length,
          2
        );
        await f.reopen();
        f.context.db.exec('DROP TRIGGER reject_retirement');
        await retire();
        await f.reopen();
        expect(
          f.context.db.orm.all(
            sql`SELECT version_id, json_extract(payload, '$.note') AS note FROM page_citation_assessments`
          )
        ).toStrictEqual([
          {
            version_id: saved.kept.version.id,
            note: 'Retained judgment'
          }
        ]);
      } finally {
        await f.close();
      }
    }
  );

for (const mode of ['delete', 'prune'] as const)
  test.server.stable(
    `${mode} protects retained exact evidence through edits, conflicts and restores until every dependent body retires`,
    async ({ databases, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;

      const f = await pageTransformFixture(databases);

      try {
        const saved = await f.run(
          Effect.gen(function* () {
            const docs = yield* Pages;
            const evidence = yield* createPage(
              { assert },
              'Evidence',
              deletionDocument('Evidence passage')
            );
            const input = { kind: 'page' as const, versionId: evidence.version.id };
            const range = { blockId: evidence.version.document.blocks[0]!.id, start: 0, end: 8 };
            const citation = {
              marker: 1,
              input,
              anchor: { type: 'authored' as const },
              target: range,
              quote: 'Evidence'
            };
            const claim = yield* docs.create({
              createKey: crypto.randomUUID(),
              title: 'Claim',
              document: deletionDocument('Claim [1]'),
              inputs: [input],
              citations: [citation]
            });

            assert.ok(claim.version);

            if (mode === 'prune')
              yield* docs.save({
                pageId: evidence.id,
                expectedVersionId: evidence.version.id,
                key: 'new-evidence',
                document: deletionDocument('New evidence')
              });

            const blocked =
              mode === 'delete'
                ? yield* docs.previewDeletion({ id: evidence.id })
                : yield* docs.previewHistory({ pageId: evidence.id, keepLatest: 1 });

            expect(blocked.blockedVersionIds).toStrictEqual([evidence.version.id]);
            const rejected =
              mode === 'delete'
                ? docs.delete({ pageId: evidence.id, token: blocked.token })
                : docs.retireHistory({
                    pageId: evidence.id,
                    keepLatest: 1,
                    token: blocked.token
                  });

            assert.ok((yield* Effect.flip(rejected)).kind === 'invalid_input');
            const intent = {
              pageId: claim.id,
              expectedVersionId: claim.version.id,
              key: 'edit',
              document: deletionDocument('Edited [1]')
            };
            const edit = yield* docs.save(intent);

            expect(yield* docs.save(intent)).toStrictEqual({ ...edit, replayed: true });
            const conflict = yield* docs.save({ ...intent, key: 'conflict' });

            assert.ok(conflict.outcome === 'conflict');
            const restored = yield* docs.restore({
              pageId: claim.id,
              expectedVersionId: edit.submittedVersionId,
              restoreVersionId: claim.version.id,
              key: 'restore'
            });

            for (const id of [
              edit.submittedVersionId,
              conflict.submittedVersionId,
              restored.submittedVersionId
            ]) {
              const v = yield* docs.version({ id });

              expect(v.inputs).toStrictEqual([input]);
              expect(v.citations).toStrictEqual([citation]);
            }

            const removeClaim = yield* docs.previewDeletion({ id: claim.id });

            yield* docs.delete({ pageId: claim.id, token: removeClaim.token });
            const preview =
              mode === 'delete'
                ? yield* docs.previewDeletion({ id: evidence.id })
                : yield* docs.previewHistory({ pageId: evidence.id, keepLatest: 1 });

            expect(preview.blockedVersionIds).toStrictEqual([]);

            if (mode === 'delete')
              yield* docs.delete({ pageId: evidence.id, token: preview.token });
            else
              yield* docs.retireHistory({
                pageId: evidence.id,
                keepLatest: 1,
                token: preview.token
              });

            return { evidence, input, citation };
          })
        );

        await f.reopen();
        await f.run(
          Effect.gen(function* () {
            const docs = yield* Pages;

            assert.ok(
              (yield* Effect.flip(docs.version({ id: saved.evidence.version.id }))).kind ===
                'not_found'
            );
            assert.ok(
              (yield* Effect.flip(
                docs.create({
                  createKey: crypto.randomUUID(),
                  title: 'No resurrection',
                  document: deletionDocument('Claim'),
                  inputs: [saved.input],
                  citations: [saved.citation]
                })
              )).kind === 'not_found'
            );

            if (mode === 'prune') {
              const current = yield* docs.page({ id: saved.evidence.id });

              assert.ok(current.version);
              assert.ok(
                (yield* Effect.flip(
                  docs.restore({
                    pageId: current.id,
                    expectedVersionId: current.version.id,
                    restoreVersionId: saved.evidence.version.id,
                    key: 'no-retired-restore'
                  })
                )).kind === 'not_found'
              );
            }
          })
        );
        expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
      } finally {
        await f.close();
      }
    }
  );
