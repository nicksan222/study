import type { ProjectId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises project RPC handlers against a test SQLite database, including           │
 * │ pagination inputs and typed lookup failures.                                             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises native RPC handlers return projects and typed failures.                      │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { ProjectsRpc } from '@study/contracts';
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Projects } from '#server/features/projects/service/index';
import { testLiveQueries } from '#testing/live-queries';

import { ProjectsRpcLive } from './index.ts';

test.server.stable(
  'native RPC handlers return projects and typed failures',
  async ({ feature, expect }) => {
    const host = await feature(
      ProjectsRpcLive.pipe(Layer.provide(testLiveQueries), Layer.provide(Projects.layer))
    );

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(ProjectsRpc, { flatten: true });
          const id = 999n as ProjectId;

          expect((yield* Effect.flip(client('projects.project', { id }))).kind).toStrictEqual(
            'not_found'
          );
          expect(Option.isNone(yield* client('projects.findProject', { id }))).toBe(true);
          expect(
            (yield* Effect.flip(client('projects.createProject', { name: ' ' }))).kind
          ).toStrictEqual('invalid_input');
          const created = yield* client('projects.createProject', { name: 'Test' });

          expect(created.icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
          const custom = yield* client('projects.setIcon', {
            id: created.id,
            icon: { kind: 'monogram', value: 'BIO', color: 'neutral' }
          });

          expect(custom.icon).toStrictEqual({ kind: 'monogram', value: 'BIO', color: 'neutral' });
          expect((yield* client('projects.project', { id: created.id })).icon).toStrictEqual({
            kind: 'monogram',
            value: 'BIO',
            color: 'neutral'
          });
          yield* client('projects.renameProject', { id: created.id, name: 'Cell Biology' });
          expect((yield* client('projects.project', { id: created.id })).icon).toStrictEqual({
            kind: 'monogram',
            value: 'BIO',
            color: 'neutral'
          });
          const automatic = yield* client('projects.setIcon', {
            id: created.id,
            icon: { kind: 'automatic', color: 'neutral' }
          });

          expect(automatic.icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
          expect(automatic.name).toStrictEqual('Cell Biology');
          expect(
            (yield* Effect.flip(
              client('projects.setIcon', {
                id,
                icon: { kind: 'monogram', value: 'A', color: 'neutral' }
              })
            )).kind
          ).toStrictEqual('not_found');
        })
      )
    );
  }
);
