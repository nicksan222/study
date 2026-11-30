import { test } from '@study/testing';

test.unit.stable(
  'keeps Practice navigation beside the landing',
  async ({ page, expect, screen }) => {
    await page.open('/practice');
    expect(
      await screen.findByRole('region', { name: 'Turn your notes into practice' })
    ).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Study navigation' })).toBeInTheDocument();
  }
);
