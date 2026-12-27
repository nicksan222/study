import { test } from '@study/tooling/testing/unit';

import { installPackages } from './apt-install';

test.for([
  { name: 'keeps the shipped index when the install works', codes: [0], ran: ['install'], code: 0 },
  {
    name: 'refreshes a stale index and tries again',
    codes: [100, 0, 0],
    ran: ['install', 'update', 'install'],
    code: 0
  },
  {
    name: 'reports an install that still fails',
    codes: [100, 0, 100],
    ran: ['install', 'update', 'install'],
    code: 100
  },
  {
    name: 'reports an index it cannot refresh',
    codes: [100, 1],
    ran: ['install', 'update'],
    code: 1
  }
])('apt-install $name', async ({ codes, ran, code }, { expect }) => {
  const remaining = [...codes];
  const actions: string[] = [];

  const result = await installPackages(['minisign'], (command) => {
    actions.push(command.find((word) => word === 'install' || word === 'update') ?? '');

    return Promise.resolve(remaining.shift() ?? 0);
  });

  expect(result).toBe(code);
  expect(actions).toEqual(ran);
});
