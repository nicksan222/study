import { fireEvent, render, screen } from '@testing-library/react';
import { vi, test } from 'vite-plus/test';

import type { ClientTestContext } from '#client/test/scenarios.tsx';

import { StudySettingsView } from './study.view';

function model({ vi }: Pick<ClientTestContext, 'vi'>) {
  return {
    data: { newCardsPerDay: 20 },
    draft: '20',
    valid: true,
    loading: false,
    pending: false,
    error: false,
    retry: vi.fn(),
    setDraft: vi.fn()
  };
}

test('exposes the actual integer bounds and leaves unchanged settings unsaved', ({ expect }) => {
  const state = model({ vi });

  render(<StudySettingsView model={state} />);
  const input = screen.getByRole('spinbutton', { name: 'New cards per day' });

  expect(input).toHaveAttribute('min', '0');
  expect(input).toHaveAttribute('max', '10000');
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.change(input, { target: { value: '0' } });
  expect(state.setDraft).toHaveBeenCalledWith('0');
});

test('shows an actionable validation message and prevents invalid saves', ({ expect }) => {
  render(<StudySettingsView model={{ ...model({ vi }), draft: '1.5', valid: false }} />);
  expect(screen.getByRole('spinbutton')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('whole number from 0 to 10,000');
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

test('changes a valid value without submitting and links validation to its field', ({ expect }) => {
  const state = { ...model({ vi }), draft: '0' };
  const { rerender } = render(<StudySettingsView model={state} />);
  const input = screen.getByRole('spinbutton');

  fireEvent.change(input, { target: { value: '30' } });
  expect(state.setDraft).toHaveBeenCalledWith('30');
  rerender(<StudySettingsView model={{ ...state, valid: false }} />);
  expect(input).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
});
