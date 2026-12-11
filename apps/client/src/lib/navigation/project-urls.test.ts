import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  stringifySearchWith
} from '@tanstack/react-router';

import { test } from '#client/test/scenarios.tsx';

import { projectUrlRewrite } from './project-urls';
import { validateSearch } from './route-contract';

const url = (path: string) => new URL(path, 'http://localhost');

test('reads project identity from the path and preserves the version and fragment', ({
  expect
}) => {
  const internal = projectUrlRewrite.input({
    url: url('/projects/2/practice/study-notes/4?project=3&pageVersion=8#note')
  })!;

  expect(internal.pathname).toBe('/practice/study-notes/4');
  expect(internal.searchParams.get('project')).toBe('2');
  expect(internal.searchParams.get('pageVersion')).toBe('8');
  expect(internal.hash).toBe('#note');
});

test.for(['0', '-1', '1.5', 'wrong', '9223372036854775808', '0002'])(
  'does not decode an invalid project identity %s into a global document route',
  (project, { expect }) => {
    const external = url(`/projects/${project}/practice/study-notes`);

    expect(projectUrlRewrite.input({ url: external })).toBeUndefined();
    expect(external.pathname).toBe(`/projects/${project}/practice/study-notes`);
  }
);

test('matches direct project paths, publishes scoped links, switches projects, and restores scope on back', async ({
  expect
}) => {
  const root = createRootRoute({ validateSearch });
  const index = createRoute({ getParentRoute: () => root, path: '/practice/study-notes' });
  const detail = createRoute({ getParentRoute: () => root, path: '/practice/study-notes/$pageId' });
  const history = createMemoryHistory({
    initialEntries: ['/projects/9007199254740993/practice/study-notes/4?pageVersion=8']
  });
  const router = createRouter({
    routeTree: root.addChildren([index, detail]),
    history,
    rewrite: projectUrlRewrite,
    parseSearch: (search) => Object.fromEntries(new URLSearchParams(search)),
    stringifySearch: stringifySearchWith(String)
  });

  await router.load();
  expect(router.state.matches.at(-1)?.routeId).toBe('/practice/study-notes/$pageId');
  expect(router.state.location.search).toEqual({
    project: '9007199254740993',
    pageVersion: '8'
  });
  expect(
    router.buildLocation({ to: '/practice/study-notes', search: { project: '2' } }).publicHref
  ).toBe('/projects/2/practice/study-notes');
  await router.navigate({ to: '/practice/study-notes', search: { project: '2' } });
  expect(history.location.href).toBe('/projects/2/practice/study-notes');
  expect(router.state.location.search.project).toBe('2');
  history.back();
  await router.load();
  expect(router.state.location.search.project).toBe('9007199254740993');
  expect(router.state.location.search.pageVersion).toBe('8');
});
