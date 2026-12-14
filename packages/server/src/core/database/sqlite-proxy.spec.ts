import { expect, test } from 'vite-plus/test';

import { LocalSqliteProxy } from './sqlite-proxy.ts';
import { openSqlite } from './sqlite-runtime.ts';

test('the proxy distinguishes an empty result from a row containing SQL null', async () => {
  const sqlite = await openSqlite(':memory:');
  const proxy = new LocalSqliteProxy(sqlite);

  try {
    await proxy.run('CREATE TABLE sample (id INTEGER)', []);
    expect(await proxy.run('INSERT INTO sample VALUES (?)', [7])).toMatchObject({ changes: 1 });
    expect(await proxy.all('SELECT id FROM sample', [])).toEqual([[7n]]);
    expect(await proxy.all('SELECT id FROM sample', [], 'object')).toEqual([{ id: 7n }]);

    const query = 'SELECT NULL AS value WHERE ?';

    expect(await proxy.get(query, [0])).toBeUndefined();
    expect(await proxy.get(query, [0], 'object')).toBeUndefined();
    expect(await proxy.get(query, [1])).toEqual([null]);
    expect(await proxy.get(query, [1], 'object')).toEqual({ value: null });
  } finally {
    sqlite.close();
  }
});
