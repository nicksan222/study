import { Injectable } from '@nestjs/common';
import type {
  AiProvider,
  ApiKeyInput,
  CancelSignInInput,
  FinishSignInInput,
  SignInAttempt,
  SignInStatus,
  StartSignInInput
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

export interface SavedAccount {
  readonly subject: string;
  readonly clientId: string;
  readonly refreshToken: string | null;
  readonly sharing: boolean;
  readonly email?: string;
}

export interface PublicAccount {
  readonly subject: string;
  readonly email?: string;
  readonly sharing: boolean;
}

@Injectable()
export class AuthService {
  providers(): AiProvider[] {
    throw new Error('Not implemented');
  }

  saveApiKey(input: ApiKeyInput): void {
    throw new Error('Not implemented');
  }

  apiKey(provider: string): string {
    throw new Error('Not implemented');
  }

  status(): SignInStatus {
    throw new Error('Not implemented');
  }

  startSignIn(input: StartSignInInput): Promise<SignInAttempt> {
    throw new Error('Not implemented');
  }

  receiveSignInCallback(input: { search: string }): Promise<boolean> {
    throw new Error('Not implemented');
  }

  finishSignIn(input: FinishSignInInput): Promise<SignInStatus> {
    throw new Error('Not implemented');
  }

  cancelSignIn(input: CancelSignInInput): Promise<boolean> {
    throw new Error('Not implemented');
  }

  signOut(): Promise<void> {
    throw new Error('Not implemented');
  }

  prepareShutdown(): Promise<void> {
    throw new Error('Not implemented');
  }

  credentialGeneration(): string {
    throw new Error('Not implemented');
  }

  publicAccount(): PublicAccount | undefined {
    throw new Error('Not implemented');
  }

  rotateRefreshToken(input: { previous: SavedAccount; token: string }): void {
    throw new Error('Not implemented');
  }

  validateBackup(tx: Transaction): boolean {
    throw new Error('Not implemented');
  }

  sanitizeBackup(tx: Transaction): void {
    throw new Error('Not implemented');
  }
}
