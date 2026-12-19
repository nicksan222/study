import { expect, test } from 'vite-plus/test';

import { spawnScopedProcess } from '../../../test/testing/support/process.ts';

test.each([
  { setting: '', levels: ['log', 'warn'] },
  { setting: '>=warn', levels: ['warn'] }
])('keeps Nest JSON logs on stderr with NEST_LOG_LEVEL="$setting"', async ({ setting, levels }) => {
  await using child = spawnScopedProcess(
    [
      process.execPath,
      '-e',
      `import { Logger } from '@nestjs/common';
       import { serverLogLevels } from './src/core/config/bun/index.ts';
       import { ServerLogger } from './src/core/observability/server-logger.ts';
       Logger.overrideLogger(new ServerLogger(serverLogLevels()));
       const logger = new Logger('Fixture');
       logger.debug('verbose details');
       logger.log('server event');
       logger.warn('warning event', { authorization: 'fixture-secret' });`
    ],
    {
      cwd: Bun.fileURLToPath(new URL('../../../', import.meta.url)),
      env: { NEST_LOG_LEVEL: setting },
      stdout: 'pipe',
      stderr: 'pipe'
    }
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text()
  ]);

  expect(code).toBe(0);
  expect(stdout).toBe('');
  const records = stderr
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown);

  expect(records).toMatchObject(levels.map((level) => ({ level, context: 'Fixture' })));
  expect(records.at(-1)).toMatchObject({
    message: 'warning event',
    params: { authorization: '[REDACTED]' }
  });
});
