import type { AnyContractProcedure } from '@orpc/contract';

import { openApiConverter } from '#core/rpc';

/** Field names such as `apiKey`, `clientSecret` or `refresh_token`, but not `intentKey`. */
const credentialName =
  /api_?key|private_?key|password|passphrase|secret|credential|(access|refresh|auth|bearer|session|id)_?token/i;

/** Binary too, but a few bytes that identify a file, not the file. */
const digestName = /^sha\d+$/i;

/** Whether the input or output holds a file's raw bytes. */
export function carriesFile(procedure: AnyContractProcedure): boolean {
  return fieldsOf(procedure).some(
    ({ name, schema }) => 'format' in schema && schema.format === 'byte' && !digestName.test(name)
  );
}

/** Whether a field of the input or output is named like a credential. */
export function carriesCredential(procedure: AnyContractProcedure): boolean {
  return fieldsOf(procedure).some(({ name }) => credentialName.test(name));
}

/** Any part of a JSON schema, with the key that holds it; a property's key is its field name. */
interface Field {
  readonly name: string;
  readonly schema: object;
}

function fieldsOf(procedure: AnyContractProcedure): Field[] {
  const { inputSchema, outputSchema } = procedure['~orpc'];
  const input = inputSchema && openApiConverter.convert(inputSchema, { strategy: 'input' })[1];
  const output = outputSchema && openApiConverter.convert(outputSchema, { strategy: 'output' })[1];

  return [...fieldsIn('input', input), ...fieldsIn('output', output)];
}

function fieldsIn(name: string, schema: unknown): Field[] {
  if (typeof schema !== 'object' || schema === null) return [];

  return [
    { name, schema },
    ...Object.entries(schema).flatMap(([key, value]) => fieldsIn(key, value))
  ];
}
