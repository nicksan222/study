import { fireEvent, render, screen } from '@testing-library/react';
import { test, vi, expect } from 'vite-plus/test';

import { RangeControl } from './range-control';

test('keeps slider movement local until release and does not save twice on blur', () => {
  const onCommit = vi.fn();

  render(
    <RangeControl
      label="Contrast"
      resetLabel="Reset contrast"
      value={100}
      defaultValue={100}
      min={75}
      max={150}
      onCommit={onCommit}
    />
  );
  const slider = screen.getByRole('slider', { name: 'Contrast' });

  fireEvent.change(slider, { target: { value: '120' } });
  expect(screen.getByText('120%')).toBeInTheDocument();
  expect(onCommit).not.toHaveBeenCalled();
  fireEvent.pointerUp(slider);
  fireEvent.blur(slider);
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(120);
});

test('keeps a saving slider focused while it ignores new values', () => {
  const onCommit = vi.fn();
  const props = {
    label: 'Contrast',
    resetLabel: 'Reset contrast',
    value: 110,
    defaultValue: 100,
    min: 75,
    max: 150,
    onCommit
  };
  const { rerender } = render(<RangeControl {...props} />);
  const slider = screen.getByRole('slider', { name: 'Contrast' });

  slider.focus();
  rerender(<RangeControl {...props} disabled />);

  // Browsers blur a natively disabled control, dropping keyboard focus after every saved step.
  expect(slider).not.toBeDisabled();
  expect(slider).toHaveAttribute('aria-disabled', 'true');
  expect(slider).toHaveFocus();
  fireEvent.change(slider, { target: { value: '120' } });
  fireEvent.keyUp(slider);
  expect(slider).toHaveAttribute('aria-valuetext', '110%');
  expect(onCommit).not.toHaveBeenCalled();
});
