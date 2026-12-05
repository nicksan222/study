import { Controller, Get, Header, Res } from '@nestjs/common';

import { RequestUrl } from '../core/rpc/request-url.decorator.ts';
import { AuthService } from './auth.service.ts';
import { callbackQuerySchema, SignInCallbackPipe } from './sign-in-callback.pipe.ts';

interface CallbackResponse {
  status(code: number): void;
}

/** The browser client forwards OpenAI's redirect here; the page tells the user to return to Study. */
@Controller('auth')
export class SignInCallbackController {
  constructor(private readonly auth: AuthService) {}

  @Get('callback')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  @Header('referrer-policy', 'no-referrer')
  callback(
    @RequestUrl({ schema: callbackQuerySchema, pipes: [SignInCallbackPipe] })
    query: URLSearchParams,
    @Res({ passthrough: true }) response: CallbackResponse
  ): string {
    const accepted = this.auth.receiveSignInCallback(query);

    response.status(accepted ? 200 : 400);

    return this.auth.signInCallbackPage(accepted);
  }
}
