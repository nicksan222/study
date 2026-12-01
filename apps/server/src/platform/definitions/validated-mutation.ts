/** @file Builds schema-validated mutations with one typed transaction boundary. */

import { StudyError } from '@study/contracts';
import { Effect, Schema } from 'effect';

import { transaction } from '#server/platform/definitions/define-store';
import type { SyncResult, Transaction } from '#server/platform/definitions/define-store';

/** Validate before opening a transaction, retaining the schema's exact input type. */
export function validatedMutation<S extends Schema.Constraint, A>(definition: {
  readonly input: S;
  readonly message: string;
  readonly write: (tx: Transaction, input: NoInfer<S['Type']>) => A & SyncResult<A>;
}) {
  const valid = Schema.is(definition.input);

  return (input: S['Type']) =>
    valid(input)
      ? transaction<A>((tx) => definition.write(tx, input))
      : Effect.fail(new StudyError('invalid_input', definition.message));
}
