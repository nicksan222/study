import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { sourceIdSchema } from './ids.ts';
import { mutation, policyOf, procedureAt, query } from './protocol.ts';

const input = z.object({ id: sourceIdSchema });

const output = z.string();

test('query and mutation builders preserve their schemas and required policies', () => {
  const read = query(input, output, { dependencies: ['sources'], refresh: 'database' });
  const write = mutation(input, output, { changes: ['sources'] });

  expect(policyOf(read)).toEqual({ kind: 'query', dependencies: ['sources'], refresh: 'database' });
  expect(policyOf(write)).toEqual({ kind: 'mutation', changes: ['sources'] });
  expect(read['~orpc'].inputSchema).toBe(input);
  expect(write['~orpc'].outputSchema).toBe(output);
});

test('procedure paths resolve only declared procedures', () => {
  const read = query(input, output, { dependencies: ['sources'], refresh: 'external' });
  const router = { sources: { read } };

  expect(procedureAt(router, ['sources', 'read'])).toBe(read);
  expect(procedureAt(router, ['sources'])).toBeUndefined();
  expect(procedureAt(router, ['sources', 'missing'])).toBeUndefined();
  expect(procedureAt(router, ['sources', 'read', 'deeper'])).toBeUndefined();
  expect(procedureAt(router, ['toString'])).toBeUndefined();
});

// Typechecked without executing intentionally invalid declarations.
function invalidDeclarations() {
  // @ts-expect-error dependency declaration is mandatory
  query(input, output);
  // @ts-expect-error changes declaration is mandatory
  mutation(input, output);
  // @ts-expect-error queries cannot declare an empty dependency set
  query(input, output, { dependencies: [], refresh: 'database' });
  // @ts-expect-error dependency keys are bounded, not arbitrary strings
  mutation(input, output, { changes: ['arbitrary'] });
  // @ts-expect-error database-free operations explicitly declare that they change nothing
  mutation(input, output, { changes: [] });
}

void invalidDeclarations;
