import { Controller, Get, HttpStatus } from '@nestjs/common';

import { RequestUrl } from '#core/rpc/request-url.decorator';

import { AuthService } from './auth.service.ts';
import { callbackQuerySchema } from './dto/sign-in.dto.ts';
import type { CallbackQuery } from './dto/sign-in.dto.ts';
import { SignInCallbackPipe } from './pipes/sign-in-callback.pipe.ts';

/** The browser client forwards OpenAI's redirect here; the page tells the user to return to Study. */
@Controller('auth')
export class SignInCallbackController {
  constructor(private readonly auth: AuthService) {}

  @Get('callback')
  callback(
    @RequestUrl({ schema: callbackQuerySchema, pipes: [new SignInCallbackPipe()] })
    query: CallbackQuery
  ): Response {
    const accepted = this.auth.receiveSignInCallback(query);

    return new Response(this.auth.signInCallbackPage(accepted), {
      status: accepted ? HttpStatus.OK : HttpStatus.BAD_REQUEST,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer'
      }
    });
  }
}
