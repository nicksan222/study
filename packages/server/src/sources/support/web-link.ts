import * as featureErrors from '../errors.ts';

/** An HTTP or HTTPS address without embedded credentials: the only kind of link Study fetches. */
export class WebLink {
  private constructor(
    /** The address as given, without surrounding whitespace. */
    readonly address: string,
    readonly url: URL
  ) {}

  static parse(address: string): WebLink {
    const trimmed = address.trim();
    const url = URL.parse(trimmed);

    if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password)
      return new WebLink(trimmed, url);

    throw featureErrors.invalidInput('Only HTTP and HTTPS URLs without credentials are supported');
  }

  /** Where a redirect `location` leads from this link, held to the same rules. */
  follow(location: string): WebLink {
    return WebLink.parse(new URL(location, this.url).href);
  }
}
