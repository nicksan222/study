/** Exercises the staged public client and server from the bundled workspace. */
import { requireEnvironment } from '@study/env';
import { createStudyClient } from '@study/server/api';

const { STUDY_PROBE_URL: url } = requireEnvironment('STUDY_PROBE_URL');

const client = createStudyClient({ url });

const health = await client.system.health({});

if (!health.workersRunning) throw new Error('Workflow workers did not start');

const name = 'Runtime smoke test';

if (Bun.argv.at(-1) === 'reopen') {
  const { items } = await client.projects.list({ limit: 10 });

  if (items.length !== 1 || items[0]?.name !== name)
    throw new Error('Project did not survive a server restart');
} else {
  await verifyChange();
}

async function verifyChange(): Promise<void> {
  const controller = new AbortController();

  try {
    const changes = await client.system.changes({}, { signal: controller.signal });
    const project = await client.projects.create({ name });
    const stored = await client.projects.get({ id: project.id });

    if (stored.name !== name) throw new Error('Created project did not round-trip through RPC');

    for await (const change of changes)
      if (change !== 'external' && change.includes('projects')) return;

    throw new Error('Change stream closed before project commit');
  } finally {
    controller.abort();
  }
}
