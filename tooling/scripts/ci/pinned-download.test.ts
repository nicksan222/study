import { test } from '@study/tooling/testing/unit';

import { downloadPinned } from './pinned-download';

const file = {
  url: 'https://downloads.example/tool.deb',
  sha256: new Bun.CryptoHasher('sha256').update('tool').digest('hex')
};

test('a pinned download returns the bytes its digest names', async ({ expect }) => {
  const archive = await downloadPinned(file, () => Promise.resolve(new Response('tool')));

  expect(new TextDecoder().decode(archive)).toBe('tool');
});

test.for([
  { name: 'changed bytes', response: new Response('tampered'), error: /has digest/ },
  {
    name: 'a file the server no longer has',
    response: new Response('', { status: 404 }),
    error: /Could not download .*: 404/
  }
])('a pinned download refuses $name', async ({ response, error }, { expect }) => {
  await expect(downloadPinned(file, () => Promise.resolve(response))).rejects.toThrow(error);
});
