import { createStudyClient, projectIdSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

const root = new URL('..', import.meta.url).pathname;

async function firstLine(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';

  for await (const chunk of stream) {
    text += decoder.decode(chunk, { stream: true });
    const end = text.indexOf('\n');

    if (end !== -1) return text.slice(0, end);
  }

  throw new Error(`process exited before writing a line: ${text}`);
}

function temporaryPath(): string {
  return `/tmp/study-${crypto.randomUUID()}.sqlite`;
}

async function removeDatabase(path: string): Promise<void> {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = Bun.file(`${path}${suffix}`);

    if (await file.exists()) await file.delete();
  }
}

/** The server process with only the given database path, whatever the test runner inherited. */
function start(databasePath?: string) {
  const database = databasePath === undefined ? [] : [`STUDY_DATABASE=${databasePath}`];

  return Bun.spawn(['env', '-u', 'STUDY_DATABASE', ...database, process.execPath, 'src/main.ts'], {
    cwd: root,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe'
  });
}

test('the process serves typed calls and closes an active change stream when stdin ends', async () => {
  const databasePath = temporaryPath();
  const child = start(databasePath);

  try {
    const line = JSON.parse(await firstLine(child.stdout)) as { url: string };

    expect(line.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const client = createStudyClient({ url: line.url });
    const changes = await client.system.changes({});
    const next = changes[Symbol.asyncIterator]().next();
    const created = await client.projects.create({ name: 'Process' });

    expect(await next).toMatchObject({ value: expect.arrayContaining(['projects']), done: false });

    expect(typeof created.id).toBe('bigint');
    expect((await client.projects.list({ limit: 10 })).items.map(({ name }) => name)).toStrictEqual(
      ['Process']
    );
    await expect(
      client.projects.get({ id: projectIdSchema.parse(created.id + 1n) })
    ).rejects.toMatchObject({
      kind: 'not_found'
    });
    const foreign = await fetch(`${line.url}/rpc/projects/list`, {
      method: 'POST',
      headers: { origin: 'https://example.com', 'content-type': 'application/json' },
      body: JSON.stringify({ json: { limit: 1 } })
    });

    expect(foreign.status).toBe(403);
    await child.stdin.end();
    expect(await child.exited).toBe(0);
  } finally {
    child.kill();
    await removeDatabase(databasePath);
  }
});

test.each(['SIGTERM', 'SIGINT'] as const)(
  'the process closes on %s and releases its database',
  async (signal) => {
    const databasePath = temporaryPath();

    try {
      const first = start(databasePath);

      await firstLine(first.stdout);
      first.kill(signal);
      expect(await first.exited).toBe(0);

      const second = start(databasePath);

      expect(JSON.parse(await firstLine(second.stdout))).toHaveProperty('url');
      await second.stdin.end();
      expect(await second.exited).toBe(0);
    } finally {
      await removeDatabase(databasePath);
    }
  }
);

test('the process refuses to start without a database path', async () => {
  const child = start();

  expect(await child.exited).not.toBe(0);
  expect(await new Response(child.stderr).text()).toContain('STUDY_DATABASE is required');
});
