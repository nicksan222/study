import { Injectable, StandardSchemaValidationPipe } from '@nestjs/common';
import { z } from 'zod';

import * as featureErrors from './errors.ts';

const loopbackOrigin = 'http://127.0.0.1';

export const callbackQuerySchema = z
  .string()
  .refine((value) => URL.canParse(value, loopbackOrigin))
  .transform((value) => new URL(value, loopbackOrigin).searchParams);

export type CallbackQuery = z.output<typeof callbackQuerySchema>;

@Injectable()
export class SignInCallbackPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({
      validateCustomDecorators: true,
      exceptionFactory: (issues) =>
        featureErrors.invalidInput('Invalid sign-in callback', { cause: issues })
    });
  }
}
