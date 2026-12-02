/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises the shared export byte budget.                                           │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks escaped UTF-8 byte counting and rejection before reading later evidence.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { exportBudget } from '@study/server';
import { test } from '@study/testing';

test.server.stable(
  'export budget counts escaped UTF-8 exactly and rejects before reading later evidence',
  ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    for (const value of [
      'é😀\n"\\',
      '\ud800',
      { id: 9n, optional: undefined, values: ['字', null, true] }
    ]) {
      const serialized = JSON.stringify(value, (_, item: unknown) =>
        typeof item === 'bigint' ? String(item) : item
      );
      const bytes = new TextEncoder().encode(serialized).length;
      const exact = exportBudget(bytes);

      exact.consume(value);
      assert.strictEqual(exact.remaining(), 0);
      expect(() => exportBudget(bytes - 1).consume(value)).toThrow(
        expect.objectContaining({ kind: 'invalid_input' })
      );
    }

    let readLater = false;
    const evidence = {
      first: 'é'.repeat(100),
      get later() {
        readLater = true;

        return 'must not read';
      }
    };

    expect(() => exportBudget(20).consume(evidence)).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    assert.ok(readLater === false);
  }
);
