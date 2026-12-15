import { StandardSchemaValidationPipe } from '@nestjs/common';

import * as featureErrors from '../errors.ts';

/** Decodes the sign-in redirect query and reports a malformed one as invalid input. */
export class SignInCallbackPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({
      validateCustomDecorators: true,
      exceptionFactory: (issues) =>
        featureErrors.invalidInput('Invalid sign-in callback', { cause: issues })
    });
  }
}
