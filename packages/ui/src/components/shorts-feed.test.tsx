import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test } from 'vite-plus/test';

import { ShortQuestionCard } from './short-question.tsx';
import { ShortsFeed } from './shorts-feed.tsx';

test('reaches the steps before the slides, and only the controls of the slide on screen', () => {
  render(
    <ShortsFeed
      label="Shorts"
      labels={{ previous: 'Previous', next: 'Next' }}
      active="b"
      onActiveChange={() => {}}
      slides={['a', 'b', 'c'].map((id) => ({
        id,
        label: id,
        stage: <button type="button">Play {id}</button>,
        details: <button type="button">Delete {id}</button>
      }))}
    />
  );

  const reachable = screen
    .getAllByRole('button')
    .filter((button) => button.closest('[inert]') === null)
    .map((button) => button.textContent || button.getAttribute('aria-label'));

  expect(reachable).toEqual(['Previous', 'Next', 'Play b', 'Delete b']);
  expect(screen.getAllByRole('article')).toHaveLength(3);
});

test('an answered question keeps the focus and its first answer', async () => {
  const user = userEvent.setup();

  render(
    <ShortQuestionCard
      heading="Quick question"
      question="What pulls the sea?"
      options={['The wind', 'The Moon']}
      answer={1}
      labels={{ right: 'Right.', wrong: 'The answer is The Moon.' }}
    />
  );
  const wrong = screen.getByRole('button', { name: 'The wind' });

  await user.click(wrong);
  expect(screen.getByText('The answer is The Moon.')).toBeVisible();
  expect(wrong).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'The Moon' }));
  expect(screen.getByText('The answer is The Moon.')).toBeVisible();
});
