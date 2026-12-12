import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { test } from 'vite-plus/test';

import { useTextDictation } from './use-text-dictation';

function Draft({ initial = 'First idea' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLTextAreaElement>(null);
  const dictation = useTextDictation({ value, onChange: setValue, input });

  return (
    <>
      <textarea
        ref={input}
        aria-label="Draft"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <button onClick={(event) => dictation.onCaptureStart(event.currentTarget)}>Capture</button>
      <button onClick={() => dictation.onTranscript('another thought')}>Finish</button>
      <button
        onClick={() => {
          dictation.onTranscript('another thought');
          dictation.onTranscript('with a detail');
        }}
      >
        Deliver two segments
      </button>
    </>
  );
}

test('replaces only the selected text after a CRLF in the controlled draft', ({ expect }) => {
  render(<Draft initial={'first\r\nsecond'} />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;

  input.setSelectionRange(6, 12);
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(input.value).toBe('first\nanother thought');
});

test('captures the intended selection before transcription finishes', ({ expect }) => {
  render(<Draft />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;

  input.setSelectionRange(6, 10);
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(input.value).toBe('First another thought');
});

test('retains typing during capture instead of restoring the earlier draft', ({ expect }) => {
  render(<Draft />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;

  input.setSelectionRange(0, 10);
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.change(input, { target: { value: 'New writing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(input.value).toBe('New writing another thought');
});

test('replaces the selection once and inserts both segments in order in the same render', ({
  expect
}) => {
  render(<Draft />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;

  input.setSelectionRange(0, 5);
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.click(screen.getByRole('button', { name: 'Deliver two segments' }));
  expect(input.value).toBe('another thought with a detail idea');
});

test('retains a user edit between dictated segments', ({ expect }) => {
  render(<Draft />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;
  const finish = screen.getByRole('button', { name: 'Finish' });

  input.setSelectionRange(0, 5);
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.click(finish);
  expect(input.value).toBe('another thought idea');
  fireEvent.change(input, { target: { value: 'A new idea with the first segment' } });
  fireEvent.click(finish);
  expect(input.value).toBe('A new idea with the first segment another thought');
});

test('does not restore a delivered segment that the user erased', ({ expect }) => {
  render(<Draft />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;
  const finish = screen.getByRole('button', { name: 'Finish' });

  input.setSelectionRange(0, 5);
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.click(finish);
  expect(input.value).toBe('another thought idea');
  fireEvent.change(input, { target: { value: 'First idea' } });
  fireEvent.click(finish);
  expect(input.value).toBe('First idea another thought');
});

test('inserts into the original draft without taking focus from another field', async ({
  expect
}) => {
  render(
    <>
      <Draft />
      <textarea aria-label="Other draft" />
    </>
  );
  const other = screen.getByRole('textbox', { name: 'Other draft' });
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;

  input.setSelectionRange(input.value.length, input.value.length);
  other.focus();
  fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  expect(input).toHaveValue('First idea another thought');
  expect(other).toHaveFocus();
});

test('places the cursor in the draft when the dictation trigger still has keyboard focus', async ({
  expect
}) => {
  render(<Draft />);
  const input = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement;
  const trigger = screen.getByRole('button', { name: 'Capture' });

  input.setSelectionRange(0, 5);
  trigger.focus();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  expect(input).toHaveFocus();
  expect(input).toHaveValue('another thought idea');
  expect(input.selectionStart).toBe('another thought'.length);
});
