import { catalogs } from '@study/localization';
import type { Project, ProjectId } from '@study/server/api';
import { screen } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

import { ShortsSubjects } from './sidebar-subjects.tsx';

const subject = (id: bigint, name: string): Project => ({
  id: id as ProjectId,
  name,
  icon: { kind: 'automatic', color: 'blue' },
  examOn: null,
  createdAt: 1n,
  updatedAt: 1n
});

const subjects = [subject(1n, 'Physics'), subject(2n, 'History')];

test('links every subject to its own feed and marks the open one', async ({
  renderInRouter,
  expect
}) => {
  renderInRouter(<ShortsSubjects subjects={subjects} project={2n as ProjectId} query="" />);

  const physics = await screen.findByRole('link', { name: 'Physics' });

  expect(physics).toHaveAttribute('href', '/shorts?project=1');
  expect(physics).not.toHaveAttribute('aria-current');
  expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
});

test.for([
  { query: ' phys', left: ['Physics'], message: false },
  { query: 'chemistry', left: [], message: true }
])(
  'finds subjects by name for "$query"',
  async ({ query, left, message }, { renderInRouter, expect }) => {
    renderInRouter(<ShortsSubjects subjects={subjects} query={query} />);
    await screen.findByLabelText(catalogs.english.Projects);

    const found = subjects
      .map(({ name }) => name)
      .filter((name) => screen.queryByRole('link', { name }) !== null);

    expect(found).toEqual(left);
    expect(screen.queryByText(catalogs.english.SearchNoResults) !== null).toBe(message);
  }
);
