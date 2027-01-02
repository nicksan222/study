import { useState } from 'react';

/** The value as it was when `holding` began, or undefined if it was held from the start. */
export function useHeld<Value>(value: Value, holding: boolean): Value | undefined {
  const [held, setHeld] = useState<Value>();

  if (holding) return held;

  if (held !== value) setHeld(() => value);

  return value;
}
