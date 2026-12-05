import { screen } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test('shows study notes as a section of Practice', async ({ page, expect }) => {
  await page.open('/practice/study-notes');
  expect(await screen.findByRole('heading', { name: 'Study notes' })).toBeVisible();
  expect(screen.getByRole('complementary', { name: 'Study navigation' })).toBeInTheDocument();
});
