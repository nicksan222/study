import type { ChatGptSignIn } from '../core/ai/providers/chatgpt/chatgpt-signin.service.ts';

export interface PublicAccount {
  readonly subject: string;
  readonly email?: string;
  readonly sharing: boolean;
}

export interface Attempt {
  readonly id: string;
  readonly signin: ChatGptSignIn;
  finishing: boolean;
}
