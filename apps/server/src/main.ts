import { serve } from './bootstrap.ts';

const databasePath = process.env.STUDY_DATABASE;

if (!databasePath) throw new Error('STUDY_DATABASE is required');

const server = await serve({ databasePath });

process.stdout.write(`${JSON.stringify({ url: server.url })}\n`);

const close = () => {
  server.close().then(
    () => process.stdin.destroy(),
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exitCode = 1;
    }
  );
};

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, close);

process.stdin.resume();
process.stdin.once('end', close);
