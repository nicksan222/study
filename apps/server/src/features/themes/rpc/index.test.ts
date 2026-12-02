import { ThemesRpc } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises theme catalog RPC calls, selection, import, and typed errors against     │
 * │ SQLite.                                                                                  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises native themes RPC exposes the catalog and typed failures.                    │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Themes } from '#server/features/themes/index';
import { testLiveQueries } from '#testing/live-queries';

import { ThemesRpcLive } from './index.ts';

test.server.stable(
  'native themes RPC exposes the catalog and typed failures',
  async ({ feature, expect }) => {
    const host = await feature(
      ThemesRpcLive.pipe(Layer.provide(testLiveQueries), Layer.provide(Themes.layer))
    );

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(ThemesRpc, { flatten: true });

          expect((yield* Effect.flip(client('themes.theme', { id: 'missing' }))).kind).toBe(
            'not_found'
          );
          expect(Option.isNone(yield* client('themes.findTheme', { id: 'missing' }))).toBe(true);
          expect((yield* Effect.flip(client('themes.importTheme', { json: '{}' }))).kind).toBe(
            'invalid_input'
          );
          yield* client('themes.importTheme', {
            json: JSON.stringify({ version: 1, id: 'rpc-test', name: 'RPC' })
          });
          yield* client('themes.selectTheme', { id: 'rpc-test' });
          expect(yield* client('themes.selectedTheme', {})).toBe('rpc-test');
          expect((yield* client('themes.theme', { id: 'rpc-test' })).name).toBe('RPC');
        })
      )
    );
  }
);
