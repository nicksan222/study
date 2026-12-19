/** @file Decodes HTML bytes to text in the encoding the document declares, as a browser would find it. */

const PRESCAN_BYTES = 1024;

const SPACE = '\t\n\f\r ';

const DEFAULT_ENCODING = 'windows-1252';

/** The encoding a label names when one declared inside the document may be used. */
function declared(label: string): string | undefined {
  try {
    const { encoding } = new TextDecoder(label);

    // The prescan read the declaration as ASCII, so the document cannot be UTF-16.
    if (encoding.startsWith('utf-16')) return 'utf-8';

    return encoding === 'x-user-defined' ? DEFAULT_ENCODING : encoding;
  } catch {
    return undefined;
  }
}

function byteOrderMark(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';

  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';

  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';

  return undefined;
}

/** The label after `charset=` in a `content` attribute value. */
function contentCharset(content: string): string | undefined {
  for (let found = content.indexOf('charset'); found >= 0;) {
    let at = found + 'charset'.length;

    while (SPACE.includes(content[at] ?? '-')) at++;

    if (content[at] !== '=') {
      found = content.indexOf('charset', at);
      continue;
    }

    do at++;
    while (SPACE.includes(content[at] ?? '-'));

    const quote = content[at];

    if (quote === '"' || quote === "'") {
      const close = content.indexOf(quote, at + 1);

      return close < 0 ? undefined : content.slice(at + 1, close);
    }

    return /^[^\t\n\f\r ;]*/.exec(content.slice(at))?.[0] || undefined;
  }

  return undefined;
}

class Prescan {
  private at = 0;

  constructor(private readonly head: string) {}

  private skip(characters: string) {
    while (this.at < this.head.length && characters.includes(this.head[this.at]!)) this.at++;
  }

  private until(characters: string): string {
    const start = this.at;

    while (this.at < this.head.length && !characters.includes(this.head[this.at]!)) this.at++;

    return this.head.slice(start, this.at).toLowerCase();
  }

  private attribute(): { name: string; value: string } | undefined {
    this.skip(SPACE + '/');

    if (this.at >= this.head.length || this.head[this.at] === '>') return undefined;

    const first = this.head[this.at++]!.toLowerCase();
    const name = first + this.until(SPACE + '/>=');

    this.skip(SPACE);

    if (this.head[this.at] !== '=') return { name, value: '' };

    this.at++;
    this.skip(SPACE);

    const quote = this.head[this.at];

    if (quote !== '"' && quote !== "'") {
      const value = this.until(SPACE + '/>');

      return this.at < this.head.length ? { name, value } : undefined;
    }

    this.at++;
    const value = this.until(quote);

    return this.head[this.at++] === quote ? { name, value } : undefined;
  }

  /** The first encoding the element's attributes settle on, read in the order they are written. */
  private meta(): string | undefined {
    let pragma: boolean | undefined;
    let awaitingPragma: string | undefined;
    let encoding: string | undefined;

    for (let attribute = this.attribute(); attribute; attribute = this.attribute()) {
      if (attribute.name === 'charset') encoding ??= declared(attribute.value);
      else if (attribute.name === 'http-equiv') {
        if (attribute.value !== 'content-type') pragma = false;
        else if (awaitingPragma === undefined) pragma ??= true;
        else encoding ??= declared(awaitingPragma);
      } else if (attribute.name === 'content') {
        const label = contentCharset(attribute.value);

        if (label !== undefined && pragma) encoding ??= declared(label);
        else if (label !== undefined) awaitingPragma ??= label;
      }
    }

    return encoding;
  }

  /** The first usable encoding a `meta` element declares. */
  encoding(): string | undefined {
    while (this.at < this.head.length) {
      const rest = this.head.slice(this.at, this.at + 6).toLowerCase();

      if (rest.startsWith('<!--')) {
        const close = this.head.indexOf('-->', this.at + 2);

        if (close < 0) return undefined;

        this.at = close + 3;
      } else if (/^<meta[\t\n\f\r ]/.test(rest)) {
        this.at += 5;
        const encoding = this.meta();

        if (encoding) return encoding;
      } else if (/^<\/?[a-z]/.test(rest)) {
        this.until(SPACE + '>');

        while (this.attribute());
      } else if (/^<[!/?]/.test(rest)) {
        this.until('>');
      } else this.at++;
    }

    return undefined;
  }
}

function xmlEncoding(head: string): string | undefined {
  const label = /^<\?xml[^>]*?encoding[\0-\x20]*=[\0-\x20]*["']([^"'>\0-\x20]*)["']/.exec(
    head
  )?.[1];

  return label === undefined ? undefined : declared(label);
}

/**
 * The encoding of an HTML document: its byte order mark, else the one it declares within its
 * first 1024 bytes, else windows-1252.
 */
export function markupEncoding(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, PRESCAN_BYTES));

  return (
    byteOrderMark(bytes) ??
    (head.startsWith('<\0?\0x\0') ? 'utf-16le' : undefined) ??
    (head.startsWith('\0<\0?\0x') ? 'utf-16be' : undefined) ??
    new Prescan(head).encoding() ??
    xmlEncoding(head) ??
    DEFAULT_ENCODING
  );
}

export function decodeMarkupText(bytes: Uint8Array): string {
  return new TextDecoder(markupEncoding(bytes)).decode(bytes);
}
