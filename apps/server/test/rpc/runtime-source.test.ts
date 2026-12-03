/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Creates and corrects sources through HTTP while the durable worker is stopped or   │
 * │ running. Reopening the application must recover pending requests and publish corrected   │
 * │ document content.                                                                        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: runtime consumes source requests made over HTTP and recovers pending requests │
 * │   on reopen; running worker processes a source created through HTTP.                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture and #server/features/sources/index with real SQLite and application │
 * │ resources; fixture cleanup closes owned resources.                                       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Sources } from '#server/features/sources/index';

type Observing = Pick<test.server.Context, 'rpc' | 'observeUntil' | 'snapshotValues'>;

const bytes = (text: string) => new TextEncoder().encode(text);

/** The next processing state for which `ready` holds, observed from the live query. */
function processed(
  { rpc, observeUntil, snapshotValues }: Observing,
  id: Parameters<Observing['rpc']['client']['sources.sourceProcessing']>[0]['id'],
  ready: (state: { documentId: unknown }) => boolean
) {
  return observeUntil(snapshotValues(rpc.client['sources.sourceProcessing.live']({ id })), ready);
}

test.server.stable(
  'runtime consumes source requests made over HTTP and recovers pending requests on reopen',
  { timeout: 15000 },
  async ({ rpc, observeUntil, snapshotValues, expect }) => {
    const observing = { rpc, observeUntil, snapshotValues };
    const { id } = await rpc.runPromise(
      rpc.client['sources.createSource']({
        name: 'notes.txt',
        bytes: bytes('Hello'),
        projectId: null
      })
    );

    await rpc.reopen();
    await rpc.app.workers.start();
    const { client } = rpc;

    await rpc.runPromise(
      Effect.gen(function* () {
        const state = yield* processed(observing, id, (value) => value.documentId !== null);

        expect(state.publishedRequestId).toBe(state.requestId);
        yield* client['sources.correctBlock']({
          id,
          documentId: state.documentId!,
          ordinal: 0,
          before: 'Hello',
          after: 'Corrected'
        });
        const corrected = yield* processed(
          observing,
          id,
          (value) => value.documentId !== null && value.documentId !== state.documentId
        );

        expect(corrected.publishedRequestId).toBe(corrected.requestId);
      })
    );
    const document = await rpc.app.nativeRuntime.runPromise(
      Effect.flatMap(Sources, (sources) => sources.sourceDocument(id))
    );

    expect(document.document.blocks[0]?.text).toBe('Corrected');
  }
);

test.server.stable(
  'running worker processes a source created through HTTP',
  { timeout: 10000 },
  async ({ rpc, observeUntil, snapshotValues, expect }) => {
    const { client } = rpc;

    await rpc.app.workers.start();
    const hits = await rpc.runPromise(
      Effect.gen(function* () {
        const source = yield* client['sources.createSource']({
          name: 'live.txt',
          bytes: bytes('Mitochondria generate ATP'),
          projectId: null
        });

        yield* processed(
          { rpc, observeUntil, snapshotValues },
          source.id,
          (value) => value.documentId !== null
        );

        return (yield* client['system.search']({ query: 'mitochondria', limit: 5 })).hits.filter(
          (hit) => hit.target.type === 'source' && hit.target.sourceId === source.id
        );
      })
    );

    expect(hits[0]?.target).toMatchObject({ type: 'source', anchor: { type: 'text' } });
  }
);

test.server.stable(
  'HTTP source upload retains exact original bytes and extraction history without authoring or projecting a Material',
  { timeout: 15000 },
  async ({ rpc, observeUntil, snapshotValues, expect }) => {
    const { client } = rpc;

    await rpc.app.workers.start();
    await rpc.runPromise(
      Effect.gen(function* () {
        const project = yield* client['projects.createProject']({ name: 'Projection' });
        const source = yield* client['sources.createSource']({
          name: 'biology.txt',
          bytes: bytes('Mitochondria generate ATP'),
          projectId: project.id
        });
        const extraction = (text: string) =>
          observeUntil(
            snapshotValues(client['sources.currentExtraction.live']({ id: source.id })),
            (value) => value?.document.blocks[0]?.text === text
          ).pipe(Effect.map((value) => value!));
        const extracted = yield* extraction('Mitochondria generate ATP');
        const listed = { projectId: project.id, archived: false, limit: 10 };

        expect((yield* client['materials.materials'](listed)).items).toHaveLength(0);
        expect((yield* client['pages.pages'](listed)).items).toHaveLength(0);
        const replaced = yield* client['sources.replaceSource']({
          id: source.id,
          expectedRevision: 1,
          name: 'updated.txt',
          bytes: bytes('Chloroplasts capture sunlight')
        });

        expect(replaced.revision).toBe(2);
        const next = yield* extraction('Chloroplasts capture sunlight');

        expect(next.sourceId).toBe(extracted.sourceId);
        expect(next.snapshotId).not.toBe(extracted.snapshotId);
        const old = yield* client['sources.extraction']({
          sourceId: source.id,
          revision: 1n,
          snapshotId: extracted.snapshotId
        });

        expect(old.document).toStrictEqual(extracted.document);

        for (const [revision, text] of [
          [1n, 'Mitochondria generate ATP'],
          [2n, 'Chloroplasts capture sunlight']
        ] as const)
          expect(
            (yield* client['sources.exportRevision']({ sourceId: source.id, revision })).bytes
          ).toStrictEqual(bytes(text));

        const history = yield* client['sources.extractions']({ sourceId: source.id, limit: 10 });

        expect(history.items.map((item) => item.snapshotId)).toStrictEqual([
          next.snapshotId,
          extracted.snapshotId
        ]);
      })
    );
    const snapshots = rpc.app.store.db.orm.all(
      sql`SELECT bytes FROM source_snapshots ORDER BY revision`
    ) as { bytes: Uint8Array }[];

    expect(snapshots.map((snapshot) => new Uint8Array(snapshot.bytes))).toStrictEqual([
      bytes('Mitochondria generate ATP'),
      bytes('Chloroplasts capture sunlight')
    ]);
  }
);
