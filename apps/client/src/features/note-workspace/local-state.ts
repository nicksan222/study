import { useSyncExternalStore } from 'react';

/** Client-lifetime workspace state that every mounted reader observes. */
export interface LocalCell<A> {
  get(): A;
  set(value: A): void;
  update(change: (value: A) => A): void;
  subscribe(listener: () => void): () => void;
}

export function localCell<A>(initial: A): LocalCell<A> {
  let value = initial;
  const listeners = new Set<() => void>();

  const set = (next: A) => {
    if (Object.is(next, value)) return;

    value = next;

    for (const listener of Array.from(listeners)) listener();
  };

  return {
    get: () => value,
    set,
    update: (change) => set(change(value)),
    subscribe(listener) {
      listeners.add(listener);

      return () => listeners.delete(listener);
    }
  };
}

/** One cell per key; keys compare by their string form, so bigint identities are stable. */
export function localFamily<K, A>(initial: (key: K) => A): (key: K) => LocalCell<A> {
  const cells = new Map<string, LocalCell<A>>();

  return (key) => {
    const identity = String(key);
    let cell = cells.get(identity);

    if (!cell) {
      cell = localCell(initial(key));
      cells.set(identity, cell);
    }

    return cell;
  };
}

export function useLocalCell<A>(cell: LocalCell<A>): A {
  return useSyncExternalStore(cell.subscribe, cell.get, cell.get);
}
