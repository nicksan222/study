import { StudyRpc } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies fixed store timestamps remain separate from live application scheduling.  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks note and backup timestamps and advancing durable deadline eligibility.          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the application composition boundary and real SQLite without browser capture.       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { makeStudyClient } from '@study/server/client';
import { test } from '@study/testing';
import { Clock, Context, Effect } from 'effect';
import { TestClock } from 'effect/testing';

test.server.stable(
  'App store timestamps remain fixed while the runtime clock advances',
  async ({ resources, expect }) => {
    const timestampClock = await Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(100_000);

        return yield* Clock.Clock;
      }).pipe(Effect.provide(TestClock.layer()))
    );
    const { app, server } = await resources.openRpc({ timestampClock });
    const note = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* makeStudyClient(StudyRpc, { baseUrl: server.url });

          const note = yield* client['notes.createNote']({ title: 'Canonical timestamp' });
          const backup = yield* client['system.createBackup']({});

          expect(backup.createdAtMs).toBe(100_000);

          return note;
        })
      )
    );

    expect(note.createdAt).toBe(100n);
    expect(app.store.clock).toBe(Context.get(Context.empty(), Clock.Clock));
    // Scheduling reads wall time, far past the fixed timestamp clock.
    const wall = Date.now();

    expect(app.store.clock.currentTimeMillisUnsafe()).toBeGreaterThanOrEqual(wall);
    expect(timestampClock.currentTimeMillisUnsafe()).toBe(100_000);
  }
);
