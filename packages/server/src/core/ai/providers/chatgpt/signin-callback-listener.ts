import { StudyError } from '#api/errors';

/** A loopback address taking one sign-in's callback until `stop`. */
export interface SignInCallbackListening {
  /** The redirect address the authorization server sends the browser back to. */
  readonly url: string;
  /** Stops taking callbacks; a response already being written still finishes. */
  stop(): void;
}

/** Another program holds the fixed loopback port a sign-in's redirect must use. */
export function loopbackPortBusy(port: number, cause?: unknown) {
  return new StudyError('transient', `Sign-in port ${port} is in use by another program`, {
    cause,
    reason: 'signin.port_busy'
  });
}

/**
 * Host port: receives the OAuth redirect on the user's own machine when no client page
 * forwards it, on `port` when given and otherwise on any free one. A taken `port` throws
 * `loopbackPortBusy`; a host that cannot listen on loopback throws `unsupported`.
 */
export abstract class SignInCallbackListener {
  /** Whether a client page of this host at `callbackUrl` can forward the redirect. */
  abstract receives(callbackUrl: string): boolean;

  abstract listen(
    respond: (params: URLSearchParams) => Response,
    port?: number
  ): SignInCallbackListening;
}
