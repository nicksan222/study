import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { pageCallbackUrlSchema } from '#auth/api';

import { SignInCallbackListener } from '../providers/chatgpt/signin-callback-listener.ts';

/** A browser cannot listen on loopback; the app's own callback page forwards the redirect. */
@Injectable()
export class WebSignInCallbackListener extends SignInCallbackListener {
  receives(callbackUrl: string): boolean {
    return (
      pageCallbackUrlSchema.safeParse(callbackUrl).success &&
      new URL(callbackUrl).origin === globalThis.location.origin
    );
  }

  listen(): never {
    throw new StudyError(
      'unsupported',
      'Signing in through a loopback redirect is unavailable in the browser'
    );
  }
}
