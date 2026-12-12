import type { ChatGptSignIn } from '#core/ai/providers/chatgpt/chatgpt-signin.service';

export interface Attempt {
  readonly id: string;
  readonly signin: ChatGptSignIn;
  finishing: boolean;
}
