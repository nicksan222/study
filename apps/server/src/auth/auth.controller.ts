import type {
  ApiKeyInput,
  CancelSignInInput,
  FinishSignInInput,
  StartSignInInput
} from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type { CallOptions, ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { AuthService } from './auth.service.ts';

@Contract('auth')
export class AuthController implements ContractImplementation<'auth'> {
  constructor(private readonly auth: AuthService) {}

  providers() {
    return this.auth.providers();
  }

  saveApiKey(input: ApiKeyInput) {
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
