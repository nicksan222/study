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
    external: optionalPackages.flatMap((name) => [name, `${name}/*`])
  });

  return process.platform === 'win32' ? `${program}.exe` : program;
}
