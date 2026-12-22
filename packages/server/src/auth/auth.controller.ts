import { Contract, Input, Signal } from '#core/rpc';
import type { ContractImplementation } from '#core/rpc';

import { AuthService } from './auth.service.ts';
import type { ApiKeyInput } from './dto/save-api-key.dto.ts';
import type {
  CancelSignInInput,
  FinishSignInInput,
  ReceiveSignInCallbackInput,
  StartSignInInput
} from './dto/sign-in.dto.ts';
import { ApiKeyInputPipe } from './pipes/api-key-input.pipe.ts';

@Contract('auth')
export class AuthController implements ContractImplementation<'auth'> {
  constructor(private readonly auth: AuthService) {}

  providers() {
    return this.auth.providers();
  }

  saveApiKey(@Input(new ApiKeyInputPipe()) input: ApiKeyInput) {
    return this.auth.saveApiKey(input);
  }

  status() {
    return this.auth.status();
  }

  startSignIn(@Input() input: StartSignInInput) {
    return this.auth.startSignIn(input);
  }

  receiveSignInCallback(@Input() { query }: ReceiveSignInCallbackInput) {
    return this.auth.receiveSignInCallback(new URLSearchParams(query));
  }

  finishSignIn(@Input() input: FinishSignInInput, @Signal() signal?: AbortSignal) {
    return this.auth.finishSignIn(input, signal);
  }

  cancelSignIn(@Input() input: CancelSignInInput) {
    return this.auth.cancelSignIn(input);
  }

  signOut() {
    return this.auth.signOut();
  }
}
