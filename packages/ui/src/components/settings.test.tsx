import { test } from '@study/testing';

import { Settings } from './settings';

test.unit.stable(
  'names a drill-in row by its visible label and describes it with its detail',
  ({ render, screen, expect }) => {
    render(
      <Settings.Item label="Uni vault" description="Completed" icon={<span />} onClick={() => {}} />
    );
    const item = screen.getByRole('button', { name: 'Uni vault' });

    expect(item).not.toHaveAttribute('aria-label');
    expect(item).toHaveAccessibleDescription('Completed');
  }
);
