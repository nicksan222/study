import { serve } from './bootstrap.ts';

// `STUDY_DATABASE` and the other settings are read and validated by the typed configuration.
const server = await serve();

process.stdout.write(`${JSON.stringify({ url: server.url })}\n`);

const close = () => {
  server.close().then(
    () => process.stdin.destroy(),
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exitCode = 1;
      process.stdin.destroy();
    }
  );
};

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, close);

process.stdin.resume();
process.stdin.once('end', close);
