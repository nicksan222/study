import { useEffect, useRef, useState } from 'react';

export function useRangeControl(
  value: number,
  disabled: boolean,
  onCommit: (value: number) => void
) {
  const [draft, setDraft] = useState(value);
  const submitted = useRef(value);

  const [previous, setPrevious] = useState({ value, disabled });

  // Reconcile controlled values after a save or failure without a second effect render.
  if (previous.value !== value || previous.disabled !== disabled) {
    setPrevious({ value, disabled });

    if (!disabled) setDraft(value);
  }

  useEffect(() => {
    if (!disabled) submitted.current = value;
  }, [value, disabled]);

  function commit(next = draft) {
    if (next === submitted.current || disabled) return;

    submitted.current = next;
    onCommit(next);
  }

  return { draft, setDraft, commit };
}
