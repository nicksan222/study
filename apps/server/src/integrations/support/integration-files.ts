import {
  MAX_INTEGRATION_BYTES,
  integrationInputSchema
} from '../entities/integration-plan.entity.ts';
import type { IntegrationInput } from '../entities/integration-plan.entity.ts';
import * as featureErrors from '../errors.ts';

function base64ByteLength(content: string) {
  return (content.length / 4) * 3 - (content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0);
}

/** Portable relative paths only; no adapter may read the host filesystem. */
export function integrationFiles(input: IntegrationInput) {
  const parsed = integrationInputSchema.parse(input);
  const files = new Map<string, (typeof parsed.files)[number]>();
  let size = 0;

  for (const file of parsed.files) {
    if (
      /^[A-Za-z]:|^\/|\\/.test(file.path) ||
      [...file.path].some((character) => character.charCodeAt(0) < 32) ||
      file.path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw featureErrors.invalidInput('Unsafe integration path');

    if (files.has(file.path)) throw featureErrors.invalidInput('Duplicate integration path');

    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.content))
      throw featureErrors.invalidInput('Invalid integration file encoding');

    size += base64ByteLength(file.content);

    if (size > MAX_INTEGRATION_BYTES)
      throw featureErrors.invalidInput('Integration exceeds transfer limit');

    files.set(file.path, file);
  }

  return files;
}
