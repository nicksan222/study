/** Packages Nest looks for and does without when they are not installed. */
const optionalPackages = [
  '@fastify/static',
  '@nestjs/microservices',
  '@nestjs/websockets',
  'class-transformer',
  'class-validator',
  'graphql'
];

/**
 * Services that start a process of their own run a program beside their source with Bun, and a
 * compiled server carries neither. They keep the addresses both have on this machine.
 */
const isolatedPrograms: Bun.BunPlugin = {
  name: 'isolated-programs',
  setup(build) {
    build.onLoad(
      { filter: /[\\/]bun[\\/](?:bun-[^\\/]+\.service|isolated-process)\.ts$/ },
      async ({ path }) => ({
        loader: 'ts',
        contents: (await Bun.file(path).text())
          .replaceAll('import.meta.url', JSON.stringify(Bun.pathToFileURL(path).href))
          .replaceAll('process.execPath', JSON.stringify(process.execPath))
      })
    );
  }
};

/**
 * Compiles the test application from its current source to a program in `directory`, so a run
 * that starts it for every journey resolves, transpiles and parses its modules only once.
 */
export async function buildTestServer(directory: string): Promise<string> {
  const program = `${directory}/study-test-server`;

  await Bun.build({
    entrypoints: [Bun.fileURLToPath(new URL('./main.ts', import.meta.url))],
    compile: { outfile: program, autoloadBunfig: false, autoloadDotenv: false },
    target: 'bun',
    format: 'esm',
    bytecode: true,
    sourcemap: 'linked',
    plugins: [isolatedPrograms],
    external: optionalPackages.flatMap((name) => [name, `${name}/*`])
  });

  return process.platform === 'win32' ? `${program}.exe` : program;
}
