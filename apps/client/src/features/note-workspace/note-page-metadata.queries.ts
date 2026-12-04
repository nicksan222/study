import { useMutation } from '@tanstack/react-query';
import type { Page } from '@study/contracts';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

export function usePageMetadata(page: Page) {
  const [title, setTitle] = useState(page.title);
  const [description, setDescription] = useState(page.description ?? '');
  const [expectedDescription] = useState(page.description ?? null);
  const operation = useMutation(orpc.pages.updateMetadata.mutationOptions());
  const mutation = {
    ...operation,
    mutate: () =>
      operation.mutate({
        id: page.id,
        title: title.trim(),
        description: description.trim() || null,
        expectedTitle: page.title,
        expectedDescription
      })
  };

  return { title, setTitle, description, setDescription, mutation };
}
