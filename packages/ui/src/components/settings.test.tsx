import { render, screen } from '@testing-library/react';
import { test, expect } from 'vite-plus/test';

import { Settings } from './settings';

test('names a drill-in row by its visible label and describes it with its detail', () => {
  render(
    <Settings.Item label="Uni vault" description="Completed" icon={<span />} onClick={() => {}} />
  );
  const item = screen.getByRole('button', { name: 'Uni vault' });

  expect(item).not.toHaveAttribute('aria-label');
  expect(item).toHaveAccessibleDescription('Completed');
});

test('a subpage moves focus to each page it shows and gives it back when it closes', () => {
  const subpage = (page: string) => (
    <Settings.Subpage page={page} title={page} back="Integrations" onBack={() => {}}>
      <p />
    </Settings.Subpage>
  );
  const opener = document.createElement('button');

  document.body.append(opener);
  opener.focus();
  const { rerender, unmount } = render(subpage('Notion'));

  expect(screen.getByRole('heading', { name: 'Notion' })).toHaveFocus();
  screen.getByRole('button', { name: 'Integrations' }).focus();
  rerender(subpage('Year one'));
  expect(screen.getByRole('heading', { name: 'Year one' })).toHaveFocus();
  unmount();
  expect(opener).toHaveFocus();
  opener.remove();
});
