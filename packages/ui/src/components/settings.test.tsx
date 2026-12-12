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
