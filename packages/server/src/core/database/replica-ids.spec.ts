import { ReplicaIds } from './replica-ids.ts';

describe('replica identities', () => {
  it('keeps simultaneous writers disjoint during bursts and clock rollback', () => {
    const a = new ReplicaIds(0n);
    const b = new ReplicaIds(1n);
    const now = Date.UTC(2026, 0, 1);
    const ids = new Set<bigint>();
    let previous = 0n;

    for (let i = 0; i < 5000; i++) {
      const current = a.next(now - i);

      expect(current > previous).toBe(true);
      ids.add(current);
      ids.add(b.next(now));
      previous = current;
    }

    expect(ids.size).toBe(10000);

    const reopened = new ReplicaIds(0n);

    reopened.observe(previous);
    expect(reopened.next(now)).toBeGreaterThan(previous);
  });

  it('rejects invalid writer numbers and exhausted clocks instead of wrapping', () => {
    expect(() => new ReplicaIds(-1n)).toThrow(RangeError);
    expect(() => new ReplicaIds(1n << 22n)).toThrow(RangeError);
    const ids = new ReplicaIds(1n);

    ids.observe((1n << 63n) - 1n);
    expect(() => ids.next(0)).toThrow(RangeError);
  });
});
