import type { Short, ShortId } from '@study/server/api';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { useMarkShortWatched } from './shorts.queries.ts';

/** Remembers a short as watched once scrolling rested on it and it began to play. */
export function useWatchedShorts(rested: Short | undefined) {
  const { mutate } = useMarkShortWatched();
  const [seen, setSeen] = useState<ShortId>();
  const marked = useRef(new Set<ShortId>());
  const watching = rested !== undefined && rested.id === seen;

  const mark = useEffectEvent(() => {
    if (rested === undefined || rested.watched || marked.current.has(rested.id)) return;

    const { id } = rested;

    marked.current.add(id);
    mutate({ id }, { onError: () => marked.current.delete(id) });
  });

  useEffect(() => {
    if (watching) mark();
  }, [watching, seen]);

  return setSeen;
}
