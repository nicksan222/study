import { useMutation } from '@tanstack/react-query';
import type { ChatMessage } from '@study/contracts';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

/** Saves optional card metadata without creating a new content version. */
export function useDescription(message: ChatMessage) {
  const [text, setText] = useState(message.description ?? '');
  const [expected] = useState(message.description ?? null);
  const operation = useMutation(orpc.notes.updateMessageDescription.mutationOptions());
  const mutation = {
    ...operation,
    mutate: () =>
      operation.mutate({
        messageId: message.id,
        description: text.trim() || null,
        expectedDescription: expected
      })
  };

  return { text, setText, mutation };
}
