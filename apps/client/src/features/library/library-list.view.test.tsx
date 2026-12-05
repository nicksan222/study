import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

import { LibraryListView } from './library-list.view';

test('renders loading and empty states from props', async ({ renderInRouter, expect }) => {
  renderInRouter(
    <LibraryListView
      state={{ status: 'pending' }}
      subjects={[]}
      blocked={false}
      query=""
      search={{}}
      reload={() => {}}
    />
  );
  expect(await screen.findByRole('status')).toHaveTextContent(catalogs.english.LoadingStudy);
});

test('retries a failed load through its callback without executing transport work', async ({
  renderInRouter,
  expect
}) => {
  const reload = vi.fn();
  const user = userEvent.setup();

  renderInRouter(
    <LibraryListView
      state={{ status: 'error', error: new StudyError('transient', 'offline') }}
      subjects={[]}
      blocked={false}
      query=""
      search={{}}
      reload={reload}
    />
  );
  await user.click(await screen.findByRole('button', { name: catalogs.english.StudyLoadError }));
  expect(reload).toHaveBeenCalledOnce();
});

test('replaces its loading announcement with the empty practice list after a completed load', ({
  expect
}) => {
  const props = {
    subjects: [],
    blocked: false,
    query: '',
    search: {},
    reload: () => {}
  };
  const { rerender } = render(<LibraryListView {...props} state={{ status: 'pending' }} />);

  expect(screen.getByRole('status')).toHaveTextContent(catalogs.english.LoadingStudy);
  rerender(<LibraryListView {...props} state={{ status: 'success', data: [] }} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByText(catalogs.english.SidebarPracticeEmpty)).toBeInTheDocument();
});
