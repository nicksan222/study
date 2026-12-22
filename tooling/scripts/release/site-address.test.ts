import { test } from '@study/tooling/testing/unit';
import { $ } from 'bun';

const root = Bun.fileURLToPath(new URL('../../../', import.meta.url));

const read = (path: string) => Bun.file(`${root}${path}`).text();

test('sign-in names the client document the website serves', async ({ expect }) => {
  const site = /site: '(.*?)'/.exec(await read('apps/landing/astro.config.mjs'))?.[1];
  const base = /base: '(.*?)'/.exec(await read('apps/web/vite.config.ts'))?.[1];
  const client = JSON.parse(await read('apps/landing/public/oauth-client.json')) as {
    client_id: string;
    client_uri: string;
    redirect_uris: string[];
  };

  // Hugging Face fetches the document from the ID itself, so a moved site breaks sign-in.
  expect(client.client_id).toBe(`${site}/oauth-client.json`);
  expect(client.client_uri).toBe(`${site}/`);
  expect(client.redirect_uris).toContain(`${site}${base}auth/callback.html`);
  expect(await read('packages/server/src/core/ai/providers/huggingface/huggingface.ts')).toContain(
    `const huggingFaceClient = '${client.client_id}'`
  );
});

test('nothing points at the retired GitHub Pages site', async ({ expect }) => {
  const retired = ['github', 'io/study'].join('.');
  const found = await $`git grep -lF ${retired}`.cwd(root).nothrow().quiet();

  expect(found.stdout.toString()).toBe('');
  // Exit 1 is git's "no match"; anything else means the search itself failed.
  expect(found.exitCode).toBe(1);
});
