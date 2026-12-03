import { projects } from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Projects } from '#server/features/projects/index';

test.server.stable(
  'server scenario owns an isolated app and bound runtime',
  async ({ server, expect }) => {
    expect(server.app.store.db.orm.select().from(projects).all()).toHaveLength(0);
    await server.run(
      Effect.flatMap(Projects, (projects) => projects.createProject({ name: 'Only in this test' }))
    );
  }
);

test.server.stable(
  'a later server scenario starts with a fresh database',
  async ({ server, expect }) => {
    expect(server.app.store.db.orm.select().from(projects).all()).toHaveLength(0);
  }
);

test.server.stable(
  'RPC scenario exposes a working client and preserves data on reopen',
  async ({ rpc, expect }) => {
    expect((await rpc.runPromise(rpc.client['system.health']({}))).workersRunning).toBe(false);
    const created = await rpc.runPromise(
      rpc.client['projects.createProject']({ name: 'Persistent scenario' })
    );

    await rpc.reopen();

    const restored = await rpc.runPromise(rpc.client['projects.project']({ id: created.id }));

    expect(restored.name).toBe('Persistent scenario');
    expect(rpc.client).toBeDefined();
  }
);

test.server.stable(
  'RPC scenario closes the endpoint even when a scoped client finalizer fails',
  async ({ rpc, expect }) => {
    await rpc.runPromise(Effect.addFinalizer(() => Effect.die(new Error('Client cleanup failed'))));
    const url = rpc.url;

    await expect(rpc.close()).rejects.toThrow('Client cleanup failed');
    await expect(fetch(url)).rejects.toThrow();
  }
);
