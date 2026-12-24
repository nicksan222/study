import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test, vi } from 'vite-plus/test';

import { ModelPicker } from './model-picker';

const names = ['One', 'Two', 'Three'];

function cards(handlers: {
  onPreview?: (name: string) => void;
  onSelect?: (name: string) => void;
}) {
  return (
    <ModelPicker.Cards label="Models" revealKey="tiny" onLeave={() => handlers.onPreview?.('')}>
      {names.map((name) => (
        <ModelPicker.Card
          key={name}
          brand="openai"
          maker="OpenAI"
          name={name}
          note="ChatGPT"
          selected={name === 'Two'}
          tabbable={name === 'Two'}
          onPreview={() => handlers.onPreview?.(name)}
          onSelect={() => handlers.onSelect?.(name)}
        />
      ))}
    </ModelPicker.Cards>
  );
}

test('Tab reaches the chosen card, arrows browse without choosing and Enter chooses', async () => {
  const onSelect = vi.fn();
  const onPreview = vi.fn();
  const user = userEvent.setup();

  render(cards({ onSelect, onPreview }));
  await user.tab();
  expect(screen.getByRole('option', { name: /Two/ })).toHaveFocus();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('option', { name: /Three/ })).toHaveFocus();
  expect(onPreview).toHaveBeenLastCalledWith('Three');
  expect(onSelect).not.toHaveBeenCalled();
  await user.keyboard('{Enter}');
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('Three');
  await user.tab();
  expect(onPreview).toHaveBeenLastCalledWith('');
});

test('arrows switch the task a choice applies to', async () => {
  const onSelect = vi.fn();
  const user = userEvent.setup();

  render(
    <ModelPicker.Tasks label="Tasks">
      {names.map((name) => (
        <ModelPicker.Task
          key={name}
          brand="anthropic"
          maker="Anthropic"
          model="Model"
          task={name}
          selected={name === 'One'}
          onSelect={() => onSelect(name)}
        />
      ))}
    </ModelPicker.Tasks>
  );
  await user.tab();
  await user.keyboard('{ArrowRight}');
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('Two');
});
