/** @file Re-exports the server’s ChatGPT session, sign-in, and private account persistence APIs. Provider implementations remain owned by the ChatGPT provider modules. */

export { AuthManager } from '#server/platform/ai/providers/chatgpt/session';
export type { Account, AccessSeed } from '#server/platform/ai/providers/chatgpt/session';
export {
  SignIn,
  acquireSignIn,
  signInCallbackPage
} from '#server/platform/ai/providers/chatgpt/signin';
export { decodeAccount, encodeAccount } from '#server/platform/ai/auth/persistence';
