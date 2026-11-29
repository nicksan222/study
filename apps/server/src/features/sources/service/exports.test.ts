/** @file Verifies original source exports. */

import type { SourceId } from '@study/contracts';
import { Database, ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Sources } from './index.ts';

test.server.stable(
  'source export returns the stored bytes and canonical link URI',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const bytes = new TextEncoder().encode('original');
          const source = yield* sources.createSource({
            name: 'original.txt',
            bytes,
            projectId: null
          });
          const exported = yield* sources.sourceExport(source.id);

          expect(exported).toStrictEqual({ source, bytes });
          const link = yield* sources.addLink({ url: 'https://example.com/path', projectId: null });
          const exportedLink = yield* sources.sourceExport(link.id);

          assert.ok(exportedLink.source.uri === 'https://example.com/path');
          assert.strictEqual(new TextDecoder().decode(exportedLink.bytes), link.uri);
          assert.ok(
            (yield* Effect.flip(sources.sourceExport(99999n as SourceId))).kind === 'not_found'
          );
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
