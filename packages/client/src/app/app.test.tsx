import { catalogs } from '@study/localization';
import { render, screen } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

import { App } from './app';

test.for(['/', '/unknown'])('opens the note starter for %s', async (url, { rpc, expect }) => {
  history.replaceState(null, '', url);
  rpc.givenWorkspace();

  render(<App transport={rpc.transport} />);
  expect(await screen.findByRole('heading', { name: catalogs.english.Notes })).toBeInTheDocument();
});

test('opens a lowercase deep link without hash routing', async ({ rpc, expect }) => {
  history.replaceState(null, '', '/projects/9007199254740993/notes');
  rpc.givenWorkspace();

  render(<App transport={rpc.transport} />);
  await screen.findByRole('heading', { name: catalogs.english.Notes });
  expect(location.pathname).toBe('/projects/9007199254740993/notes');
  expect(location.search).toBe('');
  expect(location.hash).toBe('');
});
