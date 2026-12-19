/** A loopback address taking one sign-in's callback until `stop`. */
export interface SignInCallbackListening {
  /** The redirect address the authorization server sends the browser back to. */
  readonly url: string;
  /** Stops taking callbacks; a response already being written still finishes. */
  stop(): void;
}

/**
 * Host port: receives the OAuth redirect on the user's own machine when no client page
 * forwards it. A host that cannot listen on loopback throws `unsupported`.
 */
export abstract class SignInCallbackListener {
  abstract listen(respond: (params: URLSearchParams) => Response): SignInCallbackListening;
}
