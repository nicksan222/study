import { catalogs } from '@study/localization';
import { screen } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test.for(['english', 'italian'] as const)(
  'opens the Settings page in %s',
  async (locale, { page, expect }) => {
    const { router } = await page.open('/projects/9007199254740993/settings', { locale });

    expect(
      await screen.findByRole('heading', { name: catalogs[locale].Settings })
    ).toBeInTheDocument();
    expect(router.state.location.search.project).toBe('9007199254740993');
  }
);
