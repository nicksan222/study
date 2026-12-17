import type { ChatGptSignIn } from '#core/ai';

export interface Attempt {
  readonly id: string;
  readonly signin: ChatGptSignIn;
  finishing: boolean;
}
