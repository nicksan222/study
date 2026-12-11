import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

import { useSearchProject } from './search-project';

function Subject() {
  const project = useSearchProject();

  return <output>{project === undefined ? 'none' : `subject ${project}`}</output>;
}

test.for([
  ['/practice?project=7', 'subject 7'],
  ['/practice', 'none']
] as const)('reads the subject from %s', async ([entry, shown], { expect }) => {
  const router = createRouter({
    routeTree: createRootRoute({
      validateSearch: (search): { project?: string } =>
        search.project === undefined ? {} : { project: String(search.project) },
      component: Subject
    }),
    history: createMemoryHistory({ initialEntries: [entry] })
  });

  render(<RouterProvider router={router} />);

  expect(await screen.findByText(shown)).toBeInTheDocument();
});
