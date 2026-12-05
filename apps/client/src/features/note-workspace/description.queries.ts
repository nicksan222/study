import type { ChatMessage } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

/** Saves optional card metadata without creating a new content version. */
export function useDescription(message: ChatMessage) {
  const [text, setText] = useState(message.description ?? '');
  const [expected] = useState(message.description ?? null);
  const mutation = useMutation(orpc.notes.updateMessageDescription.mutationOptions());
  const save = (options?: { onSuccess?: () => void }) =>
    mutation.mutate(
      { messageId: message.id, description: text.trim() || null, expectedDescription: expected },
      options
    );

  return { text, setText, mutation, save };
}
