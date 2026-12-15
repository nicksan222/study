/** Rules for the local sign-in callback. */
export class SignInValidation {
  private constructor() {}

  /** An IPv4 HTTP loopback callback at /auth/callback with no query, fragment or credentials. */
  static loopbackCallback(value: string): boolean {
    try {
      const url = new URL(value);

      return (
        url.protocol === 'http:' &&
        url.hostname === '127.0.0.1' &&
        url.pathname === '/auth/callback' &&
        !url.search &&
        !url.hash &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }

  /** The value parses as a URL relative to the given origin. */
  static parsesAgainst(origin: string) {
    return (value: string): boolean => URL.canParse(value, origin);
  }
}
