/** Rules for the address a sign-in returns to. */
export class SignInValidation {
  private constructor() {}

  /** An IPv4 HTTP loopback callback at /auth/callback with no query, fragment or credentials. */
  static loopbackCallback(value: string): boolean {
    const url = SignInValidation.bareUrl(value);

    return (
      url?.protocol === 'http:' && url.hostname === '127.0.0.1' && url.pathname === '/auth/callback'
    );
  }

  /** The callback page of an app that runs the server itself, with nothing after its path. */
  static pageCallback(value: string): boolean {
    const url = SignInValidation.bareUrl(value);

    return (
      (url?.protocol === 'https:' || url?.protocol === 'http:') &&
      url.pathname.endsWith('/auth/callback.html')
    );
  }

  /** The value parses as a URL relative to the given origin. */
  static parsesAgainst(origin: string) {
    return (value: string): boolean => URL.canParse(value, origin);
  }

  /** `value` as a URL, unless it carries a query, a fragment or credentials. */
  private static bareUrl(value: string): URL | null {
    const url = URL.parse(value);

    return url && !url.search && !url.hash && !url.username && !url.password ? url : null;
  }
}
