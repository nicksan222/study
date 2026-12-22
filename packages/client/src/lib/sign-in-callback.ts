/** The page a provider returns to, under the base of an app that runs the server itself. */
export const signInCallbackPath = 'auth/callback.html';

/** Same-origin channel between the callback page and the tab that started the sign-in. */
export const signInCallbackChannel = 'study-sign-in';

/** Posted by the callback page: the query the provider's redirect carried. */
type SignInCallback = { query: string };

/** Posted back once a sign-in took that query; no other tab answers. */
type SignInCallbackAccepted = { accepted: string };

/**
 * Hand redirects that reach the callback page to `receive`, which says whether they belong to
 * this tab's sign-in. The returned function stops listening.
 */
export function listenForSignInCallback(receive: (query: string) => Promise<boolean>): () => void {
  const channel = new BroadcastChannel(signInCallbackChannel);
  let listening = true;

  channel.addEventListener('message', ({ data }: MessageEvent<Partial<SignInCallback>>) => {
    const { query } = data;

    if (typeof query !== 'string') return;

    void receive(query)
      .then((accepted) => {
        if (accepted && listening)
          channel.postMessage({ accepted: query } satisfies SignInCallbackAccepted);
      })
      // The sign-in keeps waiting, so the person can cancel it and start again.
      .catch(() => {});
  });

  return () => {
    listening = false;
    channel.close();
  };
}
