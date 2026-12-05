import { Controller, Get, Header, Res } from '@nestjs/common';
import { z } from 'zod';

import { RequestUrl } from '../core/rpc/request-url.decorator.ts';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe.ts';
import { AuthService } from './auth.service.ts';

interface CallbackResponse {
  status(code: number): void;
}

const loopbackOrigin = 'http://127.0.0.1';

const callbackQuery = z
  .string()
  .refine((value) => URL.canParse(value, loopbackOrigin))
  .transform((value) => new URL(value, loopbackOrigin).searchParams);

/** The browser client forwards OpenAI's redirect here; the page tells the user to return to Study. */
@Controller('auth')
export class SignInCallbackController {
  constructor(private readonly auth: AuthService) {}

  @Get('callback')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  @Header('referrer-policy', 'no-referrer')
  callback(
    @RequestUrl(new ZodValidationPipe(callbackQuery, 'Invalid sign-in callback'))
    query: URLSearchParams,
    @Res({ passthrough: true }) response: CallbackResponse
  ): string {
    const accepted = this.auth.receiveSignInCallback(query);

    response.status(accepted ? 200 : 400);

    return this.auth.signInCallbackPage(accepted);
  }
}
