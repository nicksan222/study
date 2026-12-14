import { Contract } from '#core/rpc/contract.decorator';
import type { CallOptions, ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import { AuthService } from './auth.service.ts';
import type { ApiKeyInput } from './dto/save-api-key.dto.ts';
import type { CancelSignInInput, FinishSignInInput, StartSignInInput } from './dto/sign-in.dto.ts';
import { ApiKeyInputPipe } from './pipes/api-key-input.pipe.ts';

@Contract('auth')
export class AuthController implements ContractImplementation<'auth'> {
  constructor(private readonly auth: AuthService) {}

  providers() {
    return this.auth.providers();
  }

  saveApiKey(@Input(new ApiKeyInputPipe()) input: ApiKeyInput) {
    this.auth.saveApiKey(input);
  }

  status() {
    return this.auth.status();
  }

  startSignIn(input: StartSignInInput) {
    return this.auth.startSignIn(input);
  }

  finishSignIn(input: FinishSignInInput, { signal }: CallOptions) {
    return this.auth.finishSignIn(input, signal);
  }

  cancelSignIn(input: CancelSignInInput) {
    return this.auth.cancelSignIn(input);
  }

  signOut() {
    this.auth.signOut();
  }
}
