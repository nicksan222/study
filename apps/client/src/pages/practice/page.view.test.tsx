import { screen } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test('keeps Practice navigation beside the landing', async ({ page, expect }) => {
  await page.open('/practice');
  expect(
    await screen.findByRole('region', { name: 'Turn your notes into practice' })
  ).toBeVisible();
  expect(screen.getByRole('complementary', { name: 'Study navigation' })).toBeInTheDocument();
});
