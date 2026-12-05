import type { Page } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

export function usePageMetadata(page: Page) {
  const [title, setTitle] = useState(page.title);
  const [description, setDescription] = useState(page.description ?? '');
  const [expectedDescription] = useState(page.description ?? null);
  const mutation = useMutation(orpc.pages.updateMetadata.mutationOptions());
  const save = (options?: { onSuccess?: () => void }) =>
    mutation.mutate(
      {
        id: page.id,
        title: title.trim(),
        description: description.trim() || null,
        expectedTitle: page.title,
        expectedDescription
      },
      options
    );

  return { title, setTitle, description, setDescription, mutation, save };
}
