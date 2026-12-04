import { Controller, Get, Header, Req, Res } from '@nestjs/common';

import { AuthService } from './auth.service.ts';

interface CallbackRequest {
  readonly originalUrl: string;
}

interface CallbackResponse {
  status(code: number): { send(body: string): void };
}

/** The browser client forwards OpenAI's redirect here; the page tells the user to return to Study. */
@Controller('auth')
export class SignInCallbackController {
  constructor(private readonly auth: AuthService) {}

  @Get('callback')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  @Header('referrer-policy', 'no-referrer')
  callback(@Req() request: CallbackRequest, @Res() response: CallbackResponse): void {
    const search = new URL(request.originalUrl, 'http://127.0.0.1').search;
    const accepted = this.auth.receiveSignInCallback({ search });

    response.status(accepted ? 200 : 400).send(this.auth.signInCallbackPage(accepted));
  }
}
