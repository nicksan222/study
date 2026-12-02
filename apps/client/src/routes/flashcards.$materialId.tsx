import { createFileRoute } from '@tanstack/react-router';

import { materialRoute } from '../app/shell/practice-loaders';
import { FlashcardsMaterialPage } from '../features/practice';

export const Route = createFileRoute('/flashcards/$materialId')({
  ...materialRoute('Flashcards'),
  component: FlashcardsMaterialPage
});
