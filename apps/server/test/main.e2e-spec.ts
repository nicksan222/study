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

test('the process prints its URL, serves typed procedures and exits when stdin ends', async () => {
  const databasePath = `${(Bun.env.TMPDIR ?? '/tmp').replace(/\/$/, '')}/study-${crypto.randomUUID()}.sqlite`;
  const child = Bun.spawn(['bun', 'src/main.ts'], {
    cwd: root,
    env: { ...Bun.env, STUDY_DATABASE: databasePath },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit'
  });

  try {
    const line = JSON.parse(await firstLine(child.stdout)) as { url: string };

    expect(line.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const client = createStudyClient({ url: line.url });
    const created = await client.projects.create({ name: 'Process' });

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

    for (const suffix of ['', '-wal', '-shm']) {
      const file = Bun.file(`${databasePath}${suffix}`);

      if (await file.exists()) await file.delete();
    }
  }
});
