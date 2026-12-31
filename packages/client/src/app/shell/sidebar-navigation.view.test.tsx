import { catalogs } from '@study/localization';
import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

import { SidebarNavigation } from './sidebar-navigation.view';

test('builds typed section links retaining the selected project and invokes navigation callbacks', async ({
  renderInRouter,
  expect
}) => {
  const onNavigate = vi.fn();
  const user = userEvent.setup();

  renderInRouter(
    <SidebarNavigation
      section="practice"
      settings={false}
      project="9007199254740993"
      onNavigate={onNavigate}
    />
  );
  const pages = await screen.findByRole('link', { name: catalogs.english.Practice });

  expect(pages).toHaveAttribute('href', '/practice?project=9007199254740993');
  expect(pages).toHaveAttribute('aria-current', 'page');
  await user.click(pages);
  expect(onNavigate).toHaveBeenCalledOnce();
});

test('gives shorts a page of their own beside practice', async ({ renderInRouter, expect }) => {
  renderInRouter(
    <SidebarNavigation section="shorts" settings={false} project="7" onNavigate={() => {}} />
  );
  const shorts = await screen.findByRole('link', { name: catalogs.english.Shorts });

  expect(shorts).toHaveAttribute('href', '/shorts?project=7');
  expect(shorts).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: catalogs.english.Practice })).not.toHaveAttribute(
    'aria-current'
  );
});

test('shows section totals', async ({ renderInRouter, expect }) => {
  renderInRouter(
    <SidebarNavigation
      section="practice"
      settings={false}
      project={null}
      counts={{
        notes: { count: 12 },
        practice: { count: 34 }
      }}
      onNavigate={() => {}}
    />
  );
  const notes = await screen.findByRole('link', { name: `${catalogs.english.Notes} 12` });
  const pages = screen.getByRole('link', { name: `${catalogs.english.Practice} 34` });

  expect(notes).toHaveTextContent('12');
  expect(pages).toHaveTextContent('34');
});

test('opens a section or copies its subject-scoped link from the context menu', async ({
  renderInRouter,
  expect
}) => {
  const user = userEvent.setup();

  renderInRouter(
    <SidebarNavigation section="notes" settings={false} project="7" onNavigate={() => {}} />
  );
  await user.pointer({
    keys: '[MouseRight]',
    target: await screen.findByRole('link', { name: catalogs.english.Practice })
  });
  expect(
    await screen.findByRole('menuitem', { name: catalogs.english.ContextMenuOpen })
  ).toHaveAttribute('href', '/practice?project=7');
  await user.click(screen.getByRole('menuitem', { name: catalogs.english.CopyLink }));
  expect(await navigator.clipboard.readText()).toBe(`${location.origin}/practice?project=7`);
});
