import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import { SignInCallbackListener } from '../providers/chatgpt/signin-callback-listener.ts';

/** A browser cannot listen on loopback for the sign-in redirect. */
@Injectable()
export class WebSignInCallbackListener extends SignInCallbackListener {
  listen(): never {
    throw new StudyError(
      'unsupported',
      'Signing in through a loopback redirect is unavailable in the browser'
    );
  }
}
