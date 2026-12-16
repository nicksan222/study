import serverPackage from '../../../package.json' with { type: 'json' };
import { spawnScopedProcess, spawnTestProcessSync } from './process.ts';
import { temporaryTestDirectory } from './resources.ts';

const version = serverPackage.dependencies['@tursodatabase/sync'];

const targets: Record<string, string> = {
  'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
  'darwin-x64': 'x86_64-apple-darwin',
  'darwin-arm64': 'aarch64-apple-darwin'
};

const cache = Bun.fileURLToPath(
  new URL(`../../../../../target/test-fixtures/tursodb/${version}/`, import.meta.url)
);

/** The `tursodb` release matching the sync engine, downloaded once and checked against its digest. */
async function tursodb(): Promise<string> {
  const binary = cache + 'tursodb';

  if (await Bun.file(binary).exists()) return binary;

  const target = targets[`${process.platform}-${process.arch}`];

  if (!target) throw new TypeError(`No tursodb release for ${process.platform}-${process.arch}`);

  const asset = `https://github.com/tursodatabase/turso/releases/download/v${version}/turso_cli-${target}.tar.xz`;
  const [archive, digest] = await Promise.all(
    [asset, asset + '.sha256'].map(async (url) => {
      const response = await fetch(url);

      if (!response.ok) throw new TypeError(`Downloading ${url} failed: ${response.status}`);

      return response;
    })
  );
  const bytes = await archive!.arrayBuffer();
  const expected = (await digest!.text()).trim().split(/\s+/)[0];

  if (new Bun.CryptoHasher('sha256').update(bytes).digest('hex') !== expected)
    throw new TypeError(`${asset} does not match its published digest`);

  // Workers may race to fill the cache; each extracts privately and renames into place.
  await Bun.$`mkdir -p ${cache}`.quiet();
  await using staging = await temporaryTestDirectory({ directory: cache, prefix: 'staging-' });

  await Bun.write(staging.path + '/release.tar.xz', bytes);
  spawnTestProcessSync(['tar', '-xJf', 'release.tar.xz', '--strip-components=1'], {
    cwd: staging.path
  });
  await Bun.$`mv ${staging.path}/tursodb ${binary}`.quiet();

  return binary;
}

/** A free loopback port, released for the next process to bind. */
function freePort(): number {
  const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });

  const port = probe.port!;

  probe.stop(true);

  return port;
}

/**
 * A local Turso sync server, the remote two libraries replicate through without Turso Cloud.
 * Disposing it stops the server and deletes its database.
 */
export async function syncServer() {
  const binary = await tursodb();
  const directory = await temporaryTestDirectory({ prefix: 'study-sync-server-' });
  const port = freePort();
  const server = spawnScopedProcess(
    [binary, '--sync-server', `127.0.0.1:${port}`, directory.path + '/remote.db'],
    { env: { RUST_LOG: 'info' }, stdout: 'ignore', stderr: 'pipe' }
  );

  const log = server.stderr.pipeThrough(new TextDecoderStream()).getReader();

  // It binds right after logging its start, before it reads anything else.
  for (
    let read = await log.read();
    !read.value?.includes('Starting TursoSyncServer');
    read = await log.read()
  )
    if (read.done) throw new TypeError(`tursodb exited with ${await server.exited}`);

  // It logs every request; closing its log would end it with SIGPIPE.
  void (async () => {
    while (!(await log.read()).done);
  })();

  return {
    url: `http://127.0.0.1:${port}`,
    async [Symbol.asyncDispose]() {
      await server[Symbol.asyncDispose]();
      await directory[Symbol.asyncDispose]();
    }
  };
}
