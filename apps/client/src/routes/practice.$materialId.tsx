import { createFileRoute } from '@tanstack/react-router';

import { materialRoute } from '../app/shell/practice-loaders';
import { QuizMaterialPage } from '../features/practice';

export const Route = createFileRoute('/practice/$materialId')({
  ...materialRoute('Practice'),
  component: QuizMaterialPage
});
